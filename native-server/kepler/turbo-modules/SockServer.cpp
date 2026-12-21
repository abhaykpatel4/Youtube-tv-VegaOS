// Tiny HTTP server that runs inside the Fire Stick app:
//   GET  /                     upload & manage page (HTML given by the app)
//   GET  /api/list             {"ip","free","total","files":[{name,size,mtime}]}
//   POST /api/upload?name=X    raw request body is the file
//   POST /api/delete?name=X    delete a stored video
//   GET  /v/<name>             stream a video (supports Range for seeking)
#include "SockServer.h"

#include <arpa/inet.h>
#include <dirent.h>
#include <fcntl.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/time.h>
#include <unistd.h>

#include <algorithm>
#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <thread>
#include <vector>

using namespace com::amazon::kepler::turbomodule;

namespace SockServerTurboModule {

namespace {

std::string urlDecode(const std::string& s) {
  std::string out;
  for (size_t i = 0; i < s.size(); i++) {
    if (s[i] == '%' && i + 2 < s.size()) {
      out += static_cast<char>(std::strtol(s.substr(i + 1, 2).c_str(), nullptr, 16));
      i += 2;
    } else if (s[i] == '+') {
      out += ' ';
    } else {
      out += s[i];
    }
  }
  return out;
}

std::string lower(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return std::tolower(c); });
  return s;
}

std::string jsonEscape(const std::string& s) {
  std::string o;
  for (unsigned char c : s) {
    switch (c) {
      case '"': o += "\\\""; break;
      case '\\': o += "\\\\"; break;
      case '\n': o += "\\n"; break;
      case '\r': o += "\\r"; break;
      case '\t': o += "\\t"; break;
      default:
        if (c < 0x20) {
          char b[8];
          std::snprintf(b, sizeof(b), "\\u%04x", c);
          o += b;
        } else {
          o += static_cast<char>(c);
        }
    }
  }
  return o;
}

// Only plain file names: no folders, no hidden files, no "..".
bool safeName(const std::string& n) {
  return !n.empty() && n.size() < 240 && n[0] != '.' && n.find('/') == std::string::npos &&
         n.find('\\') == std::string::npos && n.find('\0') == std::string::npos;
}

std::string contentType(const std::string& name) {
  std::string l = lower(name);
  auto ends = [&](const char* e) {
    size_t n = std::strlen(e);
    return l.size() >= n && l.compare(l.size() - n, n, e) == 0;
  };
  if (ends(".mp4") || ends(".m4v")) return "video/mp4";
  if (ends(".webm")) return "video/webm";
  if (ends(".mkv")) return "video/x-matroska";
  if (ends(".mov")) return "video/quicktime";
  if (ends(".mp3")) return "audio/mpeg";
  if (ends(".m4a")) return "audio/mp4";
  return "application/octet-stream";
}

bool sendAll(int fd, const char* data, size_t len) {
  while (len > 0) {
    ssize_t n = send(fd, data, len, MSG_NOSIGNAL);
    if (n <= 0) {
      if (n < 0 && errno == EINTR) continue;
      return false;
    }
    data += n;
    len -= static_cast<size_t>(n);
  }
  return true;
}

bool sendStr(int fd, const std::string& s) { return sendAll(fd, s.data(), s.size()); }

const char* kCors =
    "Access-Control-Allow-Origin: *\r\n"
    "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
    "Access-Control-Allow-Headers: *\r\n";

const char* reason(int code) {
  switch (code) {
    case 200: return "OK";
    case 204: return "No Content";
    case 206: return "Partial Content";
    case 400: return "Bad Request";
    case 404: return "Not Found";
    case 413: return "Payload Too Large";
    case 416: return "Range Not Satisfiable";
    case 507: return "Insufficient Storage";
    default: return "Error";
  }
}

bool makeDirs(const std::string& path) {
  std::string cur;
  for (size_t i = 0; i < path.size(); i++) {
    cur += path[i];
    if ((path[i] == '/' && i > 0) || i + 1 == path.size()) {
      if (mkdir(cur.c_str(), 0755) != 0 && errno != EEXIST) return false;
    }
  }
  return true;
}

bool writable(const std::string& dir) {
  if (!makeDirs(dir)) return false;
  std::string probe = dir + "/.probe";
  int f = open(probe.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (f < 0) return false;
  close(f);
  unlink(probe.c_str());
  return true;
}

}  // namespace

SockServer::SockServer() {}
SockServer::~SockServer() noexcept {}

double SockServer::getMajorVersion() { return 1; }
double SockServer::getMinorVersion() { return 1; }
double SockServer::getPatchVersion() { return 0; }

void SockServer::setStatus(const std::string& s) {
  std::lock_guard<std::mutex> lock(mu_);
  status_ = s;
}

std::string SockServer::getStatus() {
  std::lock_guard<std::mutex> lock(mu_);
  return status_;
}

std::string SockServer::getStorageDir() {
  std::lock_guard<std::mutex> lock(mu_);
  return dir_;
}

std::string SockServer::getIpAddress() {
  struct ifaddrs* list = nullptr;
  if (getifaddrs(&list) != 0) return "";
  std::string best, fallback;
  for (auto* a = list; a; a = a->ifa_next) {
    if (!a->ifa_addr || a->ifa_addr->sa_family != AF_INET) continue;
    if (!(a->ifa_flags & IFF_UP) || (a->ifa_flags & IFF_LOOPBACK)) continue;
    char ip[INET_ADDRSTRLEN] = {0};
    inet_ntop(AF_INET, &reinterpret_cast<sockaddr_in*>(a->ifa_addr)->sin_addr, ip, sizeof(ip));
    std::string name = a->ifa_name ? a->ifa_name : "";
    if (name.rfind("wlan", 0) == 0 || name.rfind("eth", 0) == 0) {
      if (best.empty()) best = ip;
    } else if (fallback.empty()) {
      fallback = ip;
    }
  }
  freeifaddrs(list);
  return best.empty() ? fallback : best;
}

// Count regular (non-hidden) files in a folder; -1 if it can't be opened.
static int countFiles(const std::string& dir) {
  DIR* d = opendir(dir.c_str());
  if (!d) return -1;
  int n = 0;
  while (dirent* e = readdir(d)) {
    if (e->d_name[0] != '.') n++;
  }
  closedir(d);
  return n;
}

// Pick the storage folder. HOME is not always set (e.g. the first launch
// right after an install), so prefer whichever candidate already holds
// videos; otherwise use the first writable one.
std::string SockServer::pickStorageDir() {
  std::vector<std::string> candidates;
  if (const char* h = std::getenv("HOME")) candidates.push_back(std::string(h) + "/videos");
  if (const char* x = std::getenv("XDG_DATA_HOME")) candidates.push_back(std::string(x) + "/videos");
  candidates.push_back("/home/app_user/videos");
  candidates.push_back("/data/videos");
  for (auto& c : candidates) {
    if (countFiles(c) > 0 && writable(c)) return c;
  }
  for (auto& c : candidates) {
    if (writable(c)) return c;
  }
  return "";
}

std::string SockServer::start(double port, std::string pageHtml) {
  {
    std::lock_guard<std::mutex> lock(mu_);
    page_ = pageHtml;
  }
  if (running_.exchange(true)) return "ok";
  signal(SIGPIPE, SIG_IGN);

  std::string dir = pickStorageDir();
  if (dir.empty()) {
    running_ = false;
    return "no writable storage folder found";
  }
  {
    std::lock_guard<std::mutex> lock(mu_);
    dir_ = dir;
  }

  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) {
    running_ = false;
    return std::string("socket() failed: ") + std::strerror(errno);
  }
  int one = 1;
  setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(INADDR_ANY);
  addr.sin_port = htons(static_cast<uint16_t>(port));
  if (bind(fd, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) < 0 || listen(fd, 16) < 0) {
    std::string err = std::string("bind/listen failed: ") + std::strerror(errno);
    close(fd);
    running_ = false;
    return err;
  }
  setStatus("listening on port " + std::to_string(static_cast<int>(port)) + ", storing in " + dir);
  std::thread([this, fd]() { acceptLoop(fd); }).detach();
  return "ok";
}

void SockServer::acceptLoop(int fd) {
  for (;;) {
    int c = accept(fd, nullptr, nullptr);
    if (c < 0) {
      if (errno != EINTR) usleep(100000);
      continue;
    }
    std::thread([this, c]() {
      handle(c);
      close(c);
    }).detach();
  }
}

bool SockServer::readRequest(int client, Request& req) {
  timeval tv{30, 0};
  setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
  std::string buf;
  char tmp[4096];
  size_t end = std::string::npos;
  while ((end = buf.find("\r\n\r\n")) == std::string::npos) {
    if (buf.size() > 32768) return false;
    ssize_t n = recv(client, tmp, sizeof(tmp), 0);
    if (n <= 0) return false;
    buf.append(tmp, static_cast<size_t>(n));
  }
  std::string head = buf.substr(0, end);
  req.bodyStart = buf.substr(end + 4);

  size_t lineEnd = head.find("\r\n");
  std::string first = head.substr(0, lineEnd);
  size_t s1 = first.find(' '), s2 = first.find(' ', s1 + 1);
  if (s1 == std::string::npos || s2 == std::string::npos) return false;
  req.method = first.substr(0, s1);
  std::string target = first.substr(s1 + 1, s2 - s1 - 1);
  size_t q = target.find('?');
  req.path = urlDecode(target.substr(0, q));
  if (q != std::string::npos) {
    std::string qs = target.substr(q + 1);
    size_t pos = 0;
    while (pos <= qs.size()) {
      size_t amp = qs.find('&', pos);
      std::string kv = qs.substr(pos, amp == std::string::npos ? std::string::npos : amp - pos);
      size_t eq = kv.find('=');
      if (eq != std::string::npos) req.query[kv.substr(0, eq)] = urlDecode(kv.substr(eq + 1));
      if (amp == std::string::npos) break;
      pos = amp + 1;
    }
  }
  size_t pos = lineEnd == std::string::npos ? head.size() : lineEnd + 2;
  while (pos < head.size()) {
    size_t e = head.find("\r\n", pos);
    std::string line = head.substr(pos, e == std::string::npos ? std::string::npos : e - pos);
    size_t c = line.find(':');
    if (c != std::string::npos) {
      std::string v = line.substr(c + 1);
      v.erase(0, v.find_first_not_of(' '));
      req.headers[lower(line.substr(0, c))] = v;
    }
    if (e == std::string::npos) break;
    pos = e + 2;
  }
  return true;
}

void SockServer::sendSimple(int client, int code, const std::string& type, const std::string& body) {
  std::string h = "HTTP/1.1 " + std::to_string(code) + " " + reason(code) + "\r\n" + kCors +
                  "Content-Type: " + type + "\r\nContent-Length: " + std::to_string(body.size()) +
                  "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
  sendStr(client, h);
  sendStr(client, body);
}

void SockServer::handle(int client) {
  Request req;
  if (!readRequest(client, req)) return;
  if (req.method == "OPTIONS") {
    sendSimple(client, 204, "text/plain", "");
  } else if (req.method == "GET" && (req.path == "/" || req.path == "/index.html")) {
    std::string page;
    {
      std::lock_guard<std::mutex> lock(mu_);
      page = page_;
    }
    sendSimple(client, 200, "text/html; charset=utf-8", page);
  } else if (req.method == "GET" && req.path == "/api/list") {
    handleList(client);
  } else if (req.method == "POST" && req.path == "/api/upload") {
    handleUpload(client, req);
  } else if (req.method == "POST" && req.path == "/api/delete") {
    handleDelete(client, req);
  } else if ((req.method == "GET" || req.method == "HEAD") && req.path.rfind("/v/", 0) == 0) {
    handleFile(client, req, req.path.substr(3));
  } else {
    sendSimple(client, 404, "text/plain", "not found");
  }
}

void SockServer::handleList(int client) {
  std::string dir = getStorageDir();
  struct Entry {
    std::string name;
    long long size;
    long long mtime;
  };
  std::vector<Entry> files;
  if (DIR* d = opendir(dir.c_str())) {
    while (dirent* e = readdir(d)) {
      std::string n = e->d_name;
      if (n.empty() || n[0] == '.') continue;
      struct stat st{};
      if (stat((dir + "/" + n).c_str(), &st) == 0 && S_ISREG(st.st_mode)) {
        files.push_back({n, static_cast<long long>(st.st_size), static_cast<long long>(st.st_mtime)});
      }
    }
    closedir(d);
  }
  std::sort(files.begin(), files.end(), [](const Entry& a, const Entry& b) { return a.mtime > b.mtime; });
  struct statvfs vfs{};
  long long freeB = 0, totalB = 0;
  if (statvfs(dir.c_str(), &vfs) == 0) {
    freeB = static_cast<long long>(vfs.f_bavail) * static_cast<long long>(vfs.f_frsize);
    totalB = static_cast<long long>(vfs.f_blocks) * static_cast<long long>(vfs.f_frsize);
  }
  std::string j = "{\"ip\":\"" + jsonEscape(getIpAddress()) + "\",\"free\":" + std::to_string(freeB) +
                  ",\"total\":" + std::to_string(totalB) + ",\"dir\":\"" + jsonEscape(dir) + "\",\"files\":[";
  for (size_t i = 0; i < files.size(); i++) {
    if (i) j += ",";
    j += "{\"name\":\"" + jsonEscape(files[i].name) + "\",\"size\":" + std::to_string(files[i].size) +
         ",\"mtime\":" + std::to_string(files[i].mtime) + "}";
  }
  j += "]}";
  sendSimple(client, 200, "application/json", j);
}

void SockServer::handleUpload(int client, Request& req) {
  std::string name = req.query["name"];
  if (!safeName(name)) return sendSimple(client, 400, "text/plain", "bad file name");
  auto it = req.headers.find("content-length");
  if (it == req.headers.end()) return sendSimple(client, 400, "text/plain", "missing Content-Length");
  long long total = std::atoll(it->second.c_str());
  std::string dir = getStorageDir();

  struct statvfs vfs{};
  if (statvfs(dir.c_str(), &vfs) == 0) {
    long long freeB = static_cast<long long>(vfs.f_bavail) * static_cast<long long>(vfs.f_frsize);
    if (total + 50LL * 1024 * 1024 > freeB) {
      return sendSimple(client, 507, "text/plain", "Not enough space on the Fire Stick");
    }
  }

  // Avoid overwriting: "name (1).mp4", "name (2).mp4", ...
  std::string finalName = name;
  for (int n = 1; access((dir + "/" + finalName).c_str(), F_OK) == 0 && n < 1000; n++) {
    size_t dot = name.rfind('.');
    std::string base = dot == std::string::npos ? name : name.substr(0, dot);
    std::string ext = dot == std::string::npos ? "" : name.substr(dot);
    finalName = base + " (" + std::to_string(n) + ")" + ext;
  }
  std::string part = dir + "/.upload-" + std::to_string(reinterpret_cast<uintptr_t>(&req)) + ".part";
  int f = open(part.c_str(), O_WRONLY | O_CREAT | O_TRUNC, 0644);
  if (f < 0) return sendSimple(client, 500, "text/plain", std::string("cannot write: ") + std::strerror(errno));

  setStatus("receiving " + finalName);
  long long got = 0;
  bool ok = true;
  if (!req.bodyStart.empty()) {
    size_t take = static_cast<size_t>(std::min<long long>(total, static_cast<long long>(req.bodyStart.size())));
    ok = write(f, req.bodyStart.data(), take) == static_cast<ssize_t>(take);
    got = static_cast<long long>(take);
  }
  std::vector<char> buf(256 * 1024);
  while (ok && got < total) {
    ssize_t n = recv(client, buf.data(), static_cast<size_t>(std::min<long long>(total - got, static_cast<long long>(buf.size()))), 0);
    if (n <= 0) {
      if (n < 0 && errno == EINTR) continue;
      ok = false;
      break;
    }
    if (write(f, buf.data(), static_cast<size_t>(n)) != n) {
      ok = false;
      break;
    }
    got += n;
  }
  close(f);
  if (!ok || got != total) {
    unlink(part.c_str());
    setStatus("upload of " + finalName + " failed");
    return sendSimple(client, 400, "text/plain", "upload interrupted");
  }
  rename(part.c_str(), (dir + "/" + finalName).c_str());
  setStatus("saved " + finalName);
  sendSimple(client, 200, "application/json", "{\"ok\":true,\"name\":\"" + jsonEscape(finalName) + "\"}");
}

void SockServer::handleDelete(int client, Request& req) {
  std::string name = req.query["name"];
  if (!safeName(name)) return sendSimple(client, 400, "text/plain", "bad file name");
  if (unlink((getStorageDir() + "/" + name).c_str()) != 0) {
    return sendSimple(client, 404, "text/plain", "not found");
  }
  setStatus("deleted " + name);
  sendSimple(client, 200, "application/json", "{\"ok\":true}");
}

void SockServer::handleFile(int client, Request& req, const std::string& name) {
  if (!safeName(name)) return sendSimple(client, 400, "text/plain", "bad file name");
  std::string path = getStorageDir() + "/" + name;
  int f = open(path.c_str(), O_RDONLY);
  if (f < 0) return sendSimple(client, 404, "text/plain", "not found");
  struct stat st{};
  fstat(f, &st);
  long long size = static_cast<long long>(st.st_size);
  long long start = 0, end = size - 1;
  bool partial = false;
  auto r = req.headers.find("range");
  if (r != req.headers.end() && r->second.rfind("bytes=", 0) == 0 && size > 0) {
    std::string spec = r->second.substr(6);
    size_t dash = spec.find('-');
    std::string a = spec.substr(0, dash), b = dash == std::string::npos ? "" : spec.substr(dash + 1);
    if (!a.empty()) {
      start = std::atoll(a.c_str());
      if (!b.empty()) end = std::min(size - 1, std::atoll(b.c_str()));
    } else if (!b.empty()) {
      start = std::max(0LL, size - std::atoll(b.c_str()));
    }
    if (start > end || start >= size) {
      close(f);
      std::string h = std::string("HTTP/1.1 416 Range Not Satisfiable\r\n") + kCors +
                      "Content-Range: bytes */" + std::to_string(size) + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
      sendStr(client, h);
      return;
    }
    partial = true;
  }
  long long len = size > 0 ? end - start + 1 : 0;
  std::string h = std::string("HTTP/1.1 ") + (partial ? "206 Partial Content" : "200 OK") + "\r\n" + kCors +
                  "Content-Type: " + contentType(name) + "\r\nAccept-Ranges: bytes\r\nContent-Length: " +
                  std::to_string(len) + "\r\nConnection: close\r\n";
  if (partial) h += "Content-Range: bytes " + std::to_string(start) + "-" + std::to_string(end) + "/" + std::to_string(size) + "\r\n";
  h += "\r\n";
  if (!sendStr(client, h) || req.method == "HEAD") {
    close(f);
    return;
  }
  lseek(f, static_cast<off_t>(start), SEEK_SET);
  std::vector<char> buf(256 * 1024);
  while (len > 0) {
    ssize_t n = read(f, buf.data(), static_cast<size_t>(std::min<long long>(len, static_cast<long long>(buf.size()))));
    if (n <= 0 || !sendAll(client, buf.data(), static_cast<size_t>(n))) break;
    len -= n;
  }
  close(f);
}

}  // namespace SockServerTurboModule
