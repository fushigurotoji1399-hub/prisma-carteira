'use strict';

process.env.DB_DRIVER = 'sqlite';
const { start } = require('./server');

start()
  .then(({ port, store }) => {
    console.log(`PRISMA local em http://localhost:${port} (${store.driver})`);
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
