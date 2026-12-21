import type {KeplerTurboModule} from '@amazon-devices/keplerscript-turbomodule-api';
import {TurboModuleRegistry} from '@amazon-devices/keplerscript-turbomodule-api';

export interface SockServer extends KeplerTurboModule {
  getMajorVersion: () => number;
  getMinorVersion: () => number;
  getPatchVersion: () => number;
  /**
   * Starts the video server on 0.0.0.0:port. `pageHtml` is served at "/".
   * Returns "ok" or an error message.
   */
  start: (port: number, pageHtml: string) => string;
  /** Last status line from the server. */
  getStatus: () => string;
  /** Current Wi-Fi/LAN IPv4 address, or "" when offline. */
  getIpAddress: () => string;
  /** Folder where videos are stored. */
  getStorageDir: () => string;
}

export default TurboModuleRegistry.getEnforcing<SockServer>('SockServer');
