import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/detalhamento-tecnico")({
  beforeLoad: () => { throw redirect({ to: "/ambiente-3d", search: { aba: "detalhamento" }, replace: true }); },
});
