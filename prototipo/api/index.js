'use strict';

const { handler } = require('../server');

async function vercelHandler(req, res) {
  return handler(req, res);
}

module.exports = vercelHandler;
module.exports.default = vercelHandler;
