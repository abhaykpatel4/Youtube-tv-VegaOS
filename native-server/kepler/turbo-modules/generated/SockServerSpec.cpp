#include "SockServerSpec.h"

using namespace com::amazon::kepler::turbomodule;

namespace SockServerTurboModule {

SockServerSpec::SockServerSpec() : KeplerTurboModule("SockServer") {}

SockServerSpec::~SockServerSpec() = default;

void SockServerSpec::aggregateMethods(MethodAggregator<KeplerTurboModule>& methodAggregator) const noexcept {
  methodAggregator.addMethod("getMajorVersion", &SockServerSpec::getMajorVersion);
  methodAggregator.addMethod("getMinorVersion", &SockServerSpec::getMinorVersion);
  methodAggregator.addMethod("getPatchVersion", &SockServerSpec::getPatchVersion);
  methodAggregator.addMethod("start", &SockServerSpec::start);
  methodAggregator.addMethod("getStatus", &SockServerSpec::getStatus);
  methodAggregator.addMethod("getIpAddress", &SockServerSpec::getIpAddress);
  methodAggregator.addMethod("getStorageDir", &SockServerSpec::getStorageDir);
}

} // namespace SockServerTurboModule
