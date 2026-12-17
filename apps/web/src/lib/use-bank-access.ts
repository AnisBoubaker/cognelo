"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, type ActivityBank } from "./api";

// Preserve open drafts on ordinary focus changes. A revoked bank is no longer a valid workspace.
export function useBankAccess(bankId: string, setBank: Dispatch<SetStateAction<ActivityBank | null>>) {
  const router = useRouter();
  useEffect(() => {
    let request: AbortController | undefined;
    async function refresh() {
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const { permissions } = await api.myBankAccess(bankId, current.signal);
        if (current.signal.aborted) return;
        setBank(bank => {
          if (!bank || bank.id !== bankId || (bank.canManage === permissions.canManage &&
              bank.canEdit === permissions.canEdit && bank.canCreate === permissions.canCreate &&
              bank.canDelete === permissions.canDelete && bank.ownerId === permissions.ownerId)) return bank;
          return { ...bank, ...permissions };
        });
      } catch (error) {
        if (current.signal.aborted || !(error instanceof ApiError)) return;
        if (error.status === 403 || error.status === 404) {
          setBank(null);
          router.replace("/activity-banks");
        }
      }
    }
    window.addEventListener("focus", refresh);
    return () => { request?.abort(); window.removeEventListener("focus", refresh); };
  }, [bankId, router, setBank]);
}
