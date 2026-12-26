'use strict';
// Banco SQLite em arquivo, usando o módulo embutido do Node (node:sqlite).
// Sem dependência externa: não precisa rodar npm install para testar.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function abrirBanco(caminho) {
  if (caminho !== ':memory:') fs.mkdirSync(path.dirname(caminho), { recursive: true });
  const db = new DatabaseSync(caminho);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      login TEXT NOT NULL,
      login_norm TEXT NOT NULL UNIQUE,
      senha_hash TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('dono','funcionario')),
      ativo INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
      token_hash TEXT NOT NULL UNIQUE,
      criada_em TEXT NOT NULL,
      expira_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tentativas_login (
      login_norm TEXT PRIMARY KEY,
      falhas INTEGER NOT NULL DEFAULT 0,
      bloqueado_ate TEXT
    );
    CREATE TABLE IF NOT EXISTS pecas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT '',
      tamanho TEXT NOT NULL DEFAULT '',
      cor TEXT NOT NULL DEFAULT '',
      codigo TEXT,
      preco_centavos INTEGER,
      custo_centavos INTEGER,
      quantidade INTEGER NOT NULL DEFAULT 0 CHECK (quantidade >= 0),
      estoque_minimo INTEGER NOT NULL DEFAULT 0 CHECK (estoque_minimo >= 0),
      descricao TEXT NOT NULL DEFAULT '',
      ativa INTEGER NOT NULL DEFAULT 1,
      criado_por INTEGER REFERENCES usuarios(id),
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pecas_codigo
      ON pecas(codigo) WHERE codigo IS NOT NULL AND codigo <> '';
    CREATE TABLE IF NOT EXISTS movimentacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      peca_id INTEGER NOT NULL REFERENCES pecas(id),
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
      tipo TEXT NOT NULL CHECK (tipo IN ('entrada','saida','ajuste')),
      quantidade INTEGER NOT NULL,
      antes INTEGER NOT NULL,
      depois INTEGER NOT NULL,
      motivo TEXT NOT NULL,
      chave_operacao TEXT UNIQUE,
      criado_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS historico_eventos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      peca_id INTEGER REFERENCES pecas(id),
      usuario_id INTEGER REFERENCES usuarios(id),
      tipo TEXT NOT NULL,
      detalhe TEXT NOT NULL DEFAULT '',
      antes INTEGER,
      depois INTEGER,
      motivo TEXT,
      criado_em TEXT NOT NULL
    );
  `);
  return db;
}
module.exports = { abrirBanco };
