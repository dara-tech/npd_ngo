"use client";

import { Toaster as SonnerToaster } from "sonner";

export function Toaster() {
  return (
    <SonnerToaster
      position="top-center"
      richColors
      closeButton
      duration={3500}
      toastOptions={{
        className: "font-sans text-[13px] rounded-xl shadow-lg border",
        style: {
          marginTop: "12px",
        },
      }}
    />
  );
}
