global.logClients = global.logClients || [];
global.deviceLogs = global.deviceLogs || {};
global.deviceState = global.deviceState || {};

module.exports = {
  get logClients() {
    return global.logClients;
  },
  get deviceLogs() {
    return global.deviceLogs;
  },
  get deviceState() {
    return global.deviceState;
  },
};