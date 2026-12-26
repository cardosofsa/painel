/** Tela Lucro (0116): um painel por conta e mês, isolado por conta. Rode com `npm run test:sql`. */
import { criarBancoDeTeste } from "./banco.mjs";

const db = await criarBancoDeTeste();
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
let falhas = 0;
const confere = (nome, ok) => {
  console.log(`${ok ? "✓" : "✗"} ${nome}`);
  if (!ok) falhas++;
};
const recusa = async (nome, fn, trecho) => {
  try {
    await fn();
    confere(nome, false);
  } catch (e) {
    confere(nome, e.message.includes(trecho));
  }
};
const novoUsuario = async (email, status = "ativo") => {
  const id = (await q(`insert into auth.users (email) values ($1) returning id`, [email]))[0].id;
  await q(`insert into perfis_acesso (user_id, email, papel, status, abas) values ($1, $2, 'usuario', $3, '{}') on conflict (user_id) do update set status = $3`, [id, email, status]);
  return id;
};
await db.exec(`grant usage on schema public to authenticated, anon; grant all on all tables in schema public to authenticated; grant usage on schema auth to authenticated, anon; grant execute on all functions in schema auth to authenticated, anon;`);
const como = async (id, sql, p = []) => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${id}', false)`);
  await db.exec(`set role authenticated`);
  try {
    return (await db.query(sql, p)).rows;
  } finally {
    await db.exec(`reset role`);
  }
};
const gravar = `insert into paineis_lucro (mes, dados, gerado_em) values ($1, $2, now())
  on conflict (user_id, mes) do update set dados = excluded.dados, gerado_em = excluded.gerado_em`;

const a = await novoUsuario("lucro@e.com");
const b = await novoUsuario("lucro2@e.com");
const suspensa = await novoUsuario("lucro3@e.com", "suspenso");
await como(a, gravar, ["2026-12", { v: 1 }]);
await como(a, gravar, ["2026-12", { v: 2 }]);
const doA = await como(a, `select dados from paineis_lucro`);
confere("importar o mesmo mês substitui", doA.length === 1 && doA[0].dados.v === 2);
confere("outra conta não vê", (await como(b, `select 1 from paineis_lucro`)).length === 0);
await como(b, `delete from paineis_lucro`);
confere("outra conta não apaga", (await como(a, `select 1 from paineis_lucro`)).length === 1);
await recusa("não grava em nome de outra conta", () => como(b, `insert into paineis_lucro (user_id, mes, dados, gerado_em) values ($1, '2026-11', '{}', now())`, [a]), "row-level security");
await recusa("conta suspensa não grava", () => como(suspensa, gravar, ["2026-12", {}]), "row-level security");
await recusa("mês inválido é recusado", () => como(a, gravar, ["2026-13", {}]), "violates check");
await recusa("dados que não são objeto são recusados", () => como(a, gravar, ["2026-10", "[]"]), "violates check");

process.exit(falhas ? 1 : 0);
