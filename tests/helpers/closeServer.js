'use strict';

// Ends a test's server at once. Before Node 19, server.close() waits for the
// connections fetch() keeps open: 5 seconds each, or for ever when a
// request was refused before its body had arrived.
function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections?.();
  });
}

module.exports = { closeServer };
