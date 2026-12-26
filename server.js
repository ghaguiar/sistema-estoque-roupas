'use strict';
// Ponto de entrada: `npm start` ou `node server.js`.
const { criarServidor } = require('./src/app');
const porta = Number(process.env.PORT || 3000);
criarServidor().listen(porta, () => {
  console.log(`Sistema de Estoque de Roupas rodando em http://localhost:${porta}`);
});
