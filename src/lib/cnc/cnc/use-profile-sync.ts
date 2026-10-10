import { useEffect } from "react";
import { getMachineProfileSet, saveMachineProfileSet } from "@/lib/machine-profiles.functions";
import {
  PROFILES_CHANGED_EVENT,
  loadDeletedBuiltins,
  loadProfiles,
  replaceFromCloud,
} from "./profiles";

/**
 * Sincroniza os perfis de máquina da empresa com a nuvem:
 * ao abrir, a nuvem prevalece (se existir); cada gravação local é enviada com atraso curto.
 * Sem nuvem ainda, os perfis locais são enviados como ponto de partida.
 */
export function useMachineProfileSync(): void {
  useEffect(() => {
    let ready = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const push = () => {
      if (!ready) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        saveMachineProfileSet({
          data: {
            profiles: loadProfiles() as unknown as Record<string, unknown>[],
            deletedBuiltins: loadDeletedBuiltins(),
          },
        }).catch(() => {});
      }, 1200);
    };
    getMachineProfileSet()
      .then((remote) => {
        ready = true;
        const list = remote ? (JSON.parse(remote.profiles) as unknown[]) : [];
        if (remote && list.length) replaceFromCloud(list, remote.deletedBuiltins);
        else push();
      })
      .catch(() => {
        ready = true;
      });
    window.addEventListener(PROFILES_CHANGED_EVENT, push);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(PROFILES_CHANGED_EVENT, push);
    };
  }, []);
}
