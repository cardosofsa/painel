"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { comResultado } from "@/lib/acao";
import { lancarErroSupabase } from "@/lib/erros";
import { painelLucroSchema, validar } from "@/lib/validacao";

/** Guarda o arquivo do fechamento. O mesmo mês é substituído, menos por um arquivo mais antigo. */
export async function importarPainelLucro(entrada: unknown) {
  return comResultado(async (): Promise<{ mes: string }> => {
    const dados = validar(painelLucroSchema, entrada);
    const supabase = await createClient();
    const { data: atual, error: erroLeitura } = await supabase.from("paineis_lucro").select("gerado_em").eq("mes", dados.mes).maybeSingle();
    if (erroLeitura) {
      if (erroLeitura.code === "PGRST205" || erroLeitura.code === "42P01") throw new Error("A tela Lucro precisa da migração 0116. Aplique no Supabase e recarregue.");
      lancarErroSupabase(erroLeitura);
    }
    if (atual && Date.parse(atual.gerado_em) > Date.parse(dados.gerado_em)) throw new Error("Este arquivo é mais antigo do que o que já está na tela.");
    const { error } = await supabase
      .from("paineis_lucro")
      .upsert({ mes: dados.mes, dados, gerado_em: dados.gerado_em, importado_em: new Date().toISOString() }, { onConflict: "user_id,mes" });
    if (error) lancarErroSupabase(error);
    revalidatePath("/lucro");
    return { mes: dados.mes };
  });
}
