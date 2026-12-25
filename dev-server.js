'use strict';

const { createAppServer } = require('./lib/app-server');
const PORT = Number(process.env.PORT) || 3000;
const server = createAppServer();
server.listen(PORT, () => {
  console.log(`FluxPi dev server listening on http://localhost:${PORT}`);
});
