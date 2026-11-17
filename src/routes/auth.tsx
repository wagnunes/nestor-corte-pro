import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import nestorLogo from "@/assets/nestor-logo-completo.svg.asset.json";
import nestorLogoHorizontal from "@/assets/nestor-logo-horizontal.svg.asset.json";

export const Route = createFileRoute("/auth")({
  // Keep the access screen in the entry bundle; no split component lookup on login.
  codeSplitGroupings: [],
  head: () => ({
    meta: [
      { title: "Entrar — Nestor Corte Pro" },
      { name: "description", content: "Acesse o Nestor Corte Pro para salvar e abrir seus projetos de corte CNC." },
      { property: "og:title", content: "Entrar — Nestor Corte Pro" },
      { property: "og:description", content: "Acesse o Nestor Corte Pro para salvar e abrir seus projetos de corte CNC." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "login" | "signup" | "forgot";

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) void navigate({ to: "/", replace: true });
    });
  }, [navigate]);

  function switchMode(next: Mode) {
    setSent(false);
    setMode(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        void supabase.rpc("ensure_my_org").then(() => supabase.rpc("log_event", { _action: "login" }));
        await navigate({ to: "/", replace: true });
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (data.session) await navigate({ to: "/", replace: true });
        else toast.success("Conta criada. Confirme pelo link enviado ao seu e-mail.");
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSent(true);
        toast.success("Enviamos um link para redefinir a senha.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha na autenticação");
    } finally {
      setBusy(false);
    }
  }

  const title = mode === "login" ? "Acesse sua conta" : mode === "signup" ? "Criar conta" : "Recuperar senha";
  return (
    <main className="nestor-auth min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-6 pb-8 pt-6 sm:px-10 sm:pt-9 lg:px-16">
        <div className="flex items-center justify-between border-b border-border pb-5">
          <span className="font-mono text-[11px] font-semibold uppercase text-muted-foreground">NESTOR / CORTE PRO</span>
          <span className="hidden font-mono text-[11px] uppercase text-muted-foreground sm:block">ÁREA DE ACESSO</span>
        </div>

        <div className="mx-auto flex w-full max-w-[460px] flex-1 flex-col justify-center py-10 sm:py-16">
          <div className="mb-10 sm:mb-12">
            <img src={nestorLogo.url} alt="Nestor Corte Pro" className="hidden h-auto w-full max-w-[356px] sm:block" />
            <img src={nestorLogoHorizontal.url} alt="Nestor Corte Pro" className="block h-auto w-full max-w-[280px] sm:hidden" />
            <div className="mt-7 h-1 w-11 bg-nestor-green" aria-hidden="true" />
            <p className="mt-5 text-sm text-muted-foreground">Projetos de corte, do planejamento à produção.</p>
          </div>

          <form onSubmit={submit} className="border-t border-border pt-8">
            <div className="mb-8">
              <p className="mb-2 font-mono text-[11px] uppercase text-primary">{mode === "login" ? "IDENTIFICAÇÃO" : mode === "signup" ? "NOVA CONTA" : "ACESSO À CONTA"}</p>
              <h1 className="font-display text-3xl font-semibold text-card-foreground sm:text-4xl">{title}</h1>
              {mode === "forgot" && <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Informe seu e-mail para receber o link de redefinição.</p>}
            </div>

            <div className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="email">E-mail</Label>
                <Input id="email" type="email" autoComplete="email" placeholder="seu@email.com" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 bg-card px-4" />
              </div>
              {mode !== "forgot" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Senha</Label>
                    {mode === "login" && <Button type="button" variant="link" className="h-auto px-0 py-0 text-xs" onClick={() => switchMode("forgot")}>Esqueci a senha</Button>}
                  </div>
                  <Input id="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 bg-card px-4" />
                </div>
              )}
              {mode === "forgot" && sent && (
                <p role="status" className="border-l-2 border-nestor-green bg-secondary p-4 text-sm leading-relaxed text-muted-foreground">
                  Link enviado para <span className="font-medium text-foreground">{email}</span>. Verifique também a pasta de spam. O link abre a tela para definir a nova senha.
                </p>
              )}
              <Button type="submit" size="lg" className="mt-2 h-11 w-full" disabled={busy}>
                {busy ? "Aguarde…" : mode === "forgot" && sent ? "Reenviar link" : mode === "login" ? "Entrar" : title}
              </Button>
            </div>

            <div className="mt-7 flex items-center justify-center gap-1 text-sm text-muted-foreground">
              {mode === "login" ? <>
                <span>Ainda não tem uma conta?</span>
                <Button type="button" variant="link" className="h-auto px-1 py-0 text-sm" onClick={() => switchMode("signup")}>Criar conta</Button>
              </> : <Button type="button" variant="link" className="h-auto px-1 py-0 text-sm" onClick={() => switchMode("login")}>Voltar para entrar</Button>}
            </div>
          </form>
        </div>

        <div className="flex items-center justify-between border-t border-border pt-5 font-mono text-[10px] uppercase text-muted-foreground">
          <span>NESTOR CORTE PRO</span>
          <span>PRODUÇÃO CNC</span>
        </div>
      </div>
    </main>
  );
}
