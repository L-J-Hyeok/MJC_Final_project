'use strict';

require('../config/loadEnv')();
const db = require('./connection');

(async function () {
  const env = process.env;
  if (!env.DB_PASSWORD || !env.DB_PASSWORD.trim()) {
    console.log('=== Supabase PostgreSQL 연결 진단 ===');
    console.log('[안내] 로컬 backend/.env 파일에 Supabase DB 비밀번호(DB_PASSWORD)가 아직 설정되어 있지 않습니다.');
    console.log('');
    console.log('비밀번호 설정 방법:');
    console.log('1. backend/.env 파일을 엽니다.');
    console.log('2. DB_PASSWORD= 항목에 발급받은 Supabase 데이터베이스 비밀번호를 입력하고 저장합니다.');
    console.log('   (예: DB_PASSWORD=your_actual_password)');
    console.log('3. `node db/check.js` 명령을 다시 실행하여 SELECT 1 연결 테스트를 완료합니다.');
    console.log('');
    console.log('보안 주의: 비밀번호는 Git에 커밋하거나 터미널 로그/채팅에 공개하지 마세요.');
    process.exitCode = 1;
    return;
  }

  try {
    const connection = await db.connect({ skipModels: true });
    const [[oneRow]] = await connection.query('SELECT 1 AS result');
    const [[verRow]] = await connection.query('SELECT VERSION() AS version');
    console.log('=== Supabase PostgreSQL 연결 성공 ===');
    console.log(`DB_CONNECTION_OK (${connection.getDialect().toUpperCase()})`);
    console.log(`SELECT 1 RESULT: ${oneRow.result}`);
    console.log(`DATABASE VERSION: ${verRow.version}`);
    console.log('SSL ENABLED: true');
  } catch (error) {
    console.error(`DB_CONNECTION_FAILED: ${db.publicCode(error)}`);
    process.exitCode = 1;
  } finally {
    await db.close().catch(() => {});
  }
}());
