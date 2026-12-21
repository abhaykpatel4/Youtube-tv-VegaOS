#include "generated/SockServerSpec.h"

#include <atomic>
#include <map>
#include <mutex>
#include <string>

namespace SockServerTurboModule {

class SockServer : public SockServerSpec {
 public:
  SockServer();
  ~SockServer() noexcept;

  double getMajorVersion() override;
  double getMinorVersion() override;
  double getPatchVersion() override;
  std::string start(double port, std::string pageHtml) override;
  std::string getStatus() override;
  std::string getIpAddress() override;
  std::string getStorageDir() override;

 private:
  struct Request {
    std::string method, path;
    std::map<std::string, std::string> query, headers;
    std::string bodyStart;  // bytes already read past the headers
  };

  void acceptLoop(int fd);
  void handle(int client);
  bool readRequest(int client, Request& req);
  void sendSimple(int client, int code, const std::string& type, const std::string& body);
  void handleList(int client);
  void handleUpload(int client, Request& req);
  void handleDelete(int client, Request& req);
  void handleFile(int client, Request& req, const std::string& name);
  std::string pickStorageDir();
  void setStatus(const std::string& s);

  std::atomic<bool> running_{false};
  std::mutex mu_;
  std::string status_ = "not started";
  std::string page_;
  std::string dir_;
};

}  // namespace SockServerTurboModule
