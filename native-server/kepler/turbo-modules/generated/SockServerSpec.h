#pragma once

#include <Kepler/turbomodule/ArrayBuffer.h>
#include <Kepler/turbomodule/Callback.h>
#include <Kepler/turbomodule/Error.h>
#include <Kepler/turbomodule/HostCallback.h>
#include <Kepler/turbomodule/JSValue.h>
#include <Kepler/turbomodule/KeplerTurboModule.h>
#include <Kepler/turbomodule/NativeObject.h>
#include <Kepler/turbomodule/Promise.h>
#include <Kepler/turbomodule/TMLog.h>

#include <string>
#include <vector>

namespace SockServerTurboModule {

class SockServerSpec : public com::amazon::kepler::turbomodule::KeplerTurboModule {
protected:
  SockServerSpec();
  virtual ~SockServerSpec() = 0;

public:
  void aggregateMethods(com::amazon::kepler::turbomodule::MethodAggregator<KeplerTurboModule>& methodAggregator) const noexcept override;

  virtual double getMajorVersion() = 0;
  virtual double getMinorVersion() = 0;
  virtual double getPatchVersion() = 0;
  virtual std::string start(double port, std::string pageHtml) = 0;
  virtual std::string getStatus() = 0;
  virtual std::string getIpAddress() = 0;
  virtual std::string getStorageDir() = 0;
};

} // namespace SockServerTurboModule
