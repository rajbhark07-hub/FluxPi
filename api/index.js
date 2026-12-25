'use strict';

const os = require('os');
const path = require('path');
const { createAppHandler } = require('../lib/app-server');

const handleRequest = createAppHandler({
  ledgerFile: path.join(os.tmpdir(), 'fluxpi-payments-ledger.json')
});

module.exports = async function vercelHandler(req, res) {
  return handleRequest(req, res);
};
