import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Entrar — CNC NEST PRO" },
      { name: "description", content: "Acesse sua conta para salvar e abrir projetos de corte CNC." },
      { property: "og:title", content: "Entrar — CNC NEST PRO" },
      { property: "og:description", content: "Acesse sua conta para salvar e abrir projetos de corte CNC." },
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

  const title = mode === "login" ? "Entrar" : mode === "signup" ? "Criar conta" : "Recuperar senha";
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-md border border-border bg-card p-6 shadow-sm">
        <div>
          <p className="tech-label">CNC NEST PRO</p>
          <h1 className="font-display text-2xl font-semibold text-foreground">{title}</h1>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email">E-mail</Label>
          <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {mode !== "forgot" && (
          <div className="space-y-1.5">
            <Label htmlFor="password">Senha</Label>
            <Input id="password" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        )}
        {mode === "forgot" && sent && (
          <p className="rounded-sm border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            Link enviado para <span className="text-foreground">{email}</span>. Verifique também a pasta de spam. O link
            abre a tela para definir a nova senha.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Aguarde…" : mode === "forgot" && sent ? "Reenviar link" : title}
        </Button>
        <div className="flex justify-between text-xs">
          {mode === "login" ? (
            <>
              <button type="button" className="text-primary hover:underline" onClick={() => switchMode("signup")}>Criar conta</button>
              <button type="button" className="text-muted-foreground hover:underline" onClick={() => switchMode("forgot")}>Esqueci a senha</button>
            </>
          ) : (
            <button type="button" className="text-primary hover:underline" onClick={() => switchMode("login")}>Voltar para entrar</button>
          )}
        </div>
      </form>
    </div>
  );
}
