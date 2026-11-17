import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/reset-password")({
  codeSplitGroupings: [],
  ssr: false,
  head: () => ({
    meta: [
      { title: "Nova senha — CNC NEST PRO" },
      { name: "description", content: "Defina uma nova senha para sua conta CNC NEST PRO." },
      { property: "og:title", content: "Nova senha — CNC NEST PRO" },
      { property: "og:description", content: "Defina uma nova senha para sua conta CNC NEST PRO." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<"checking" | "ready" | "invalid">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY" || session) setStatus("ready");
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setStatus((prev) => (prev === "ready" ? prev : data.session ? "ready" : "invalid"));
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const mismatch = confirm.length > 0 && password !== confirm;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      toast.error("As senhas não coincidem.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return void toast.error(error.message);
    toast.success("Senha atualizada.");
    await navigate({ to: "/", replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-4 rounded-md border border-border bg-card p-6 shadow-sm">
        <div>
          <p className="tech-label">CNC NEST PRO</p>
          <h1 className="font-display text-2xl font-semibold text-foreground">Nova senha</h1>
        </div>

        {status === "checking" && <p className="text-sm text-muted-foreground">Verificando o link…</p>}

        {status === "invalid" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Este link de recuperação é inválido ou já expirou. Solicite um novo link para continuar.
            </p>
            <Button className="w-full" onClick={() => void navigate({ to: "/auth", replace: true })}>
              Solicitar novo link
            </Button>
          </div>
        )}

        {status === "ready" && (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="password">Nova senha</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                />
                <button
                  type="button"
                  aria-label={show ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => setShow((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Confirmar nova senha</Label>
              <Input
                id="confirm"
                type={show ? "text" : "password"}
                required
                minLength={6}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
              {mismatch && <p className="text-xs text-destructive">As senhas não coincidem.</p>}
            </div>
            <Button type="submit" className="w-full" disabled={busy || mismatch || password.length < 6}>
              {busy ? "Salvando…" : "Salvar senha"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
