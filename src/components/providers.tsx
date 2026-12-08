"use client";

import * as Tooltip from "@radix-ui/react-tooltip";
import { MotionConfig } from "framer-motion";
import { ThemeProvider, useTheme } from "next-themes";
import type { ReactNode } from "react";
import { Toaster } from "sonner";

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      theme={resolvedTheme === "dark" ? "dark" : "light"}
      position="bottom-right"
      toastOptions={{ className: "font-sans" }}
    />
  );
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="data-theme" defaultTheme="system" enableSystem disableTransitionOnChange>
      <MotionConfig reducedMotion="user">
        <Tooltip.Provider delayDuration={200}>{children}</Tooltip.Provider>
        <ThemedToaster />
      </MotionConfig>
    </ThemeProvider>
  );
}
