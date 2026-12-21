import { createContext, useContext } from "react";

export const ToastContext = createContext(() => {});
export const ConfirmContext = createContext(async () => false);

// toast("Saved")
export const useToast = () => useContext(ToastContext);

// if (await confirm({ title, body, action: "Delete" })) …
export const useConfirm = () => useContext(ConfirmContext);
