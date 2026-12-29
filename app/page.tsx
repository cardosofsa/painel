import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Sistema de uso pessoal: não há página de apresentação. Quem tem sessão vai direto para o
 * painel; quem não tem, para o login.
 */
export default async function Home() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  redirect(data?.claims?.sub ? "/dashboard" : "/login");
}
