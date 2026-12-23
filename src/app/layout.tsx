import type { Metadata, Viewport } from "next";
import { Geist, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MotionProvider } from "@/components/effects/MotionProvider";
import "./globals.css";
import { cn } from "@/lib/utils";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "Mellon",
  description:
    "An active learning workbench that helps you truly understand concepts, papers, and code through productive friction.",
  applicationName: "Mellon",
};

export const viewport: Viewport = {
  colorScheme: "dark light",
  themeColor: "#12151a",
};

const themeInitScript = `(function(){try{var r=document.documentElement,mode=localStorage.getItem('mellon-theme')||localStorage.getItem('learnharness-theme'),storedPreset=localStorage.getItem('mellon-preset'),preset=(!storedPreset||storedPreset==='t3')?'slate':storedPreset,dark=mode==='dark'||(mode!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);r.classList.toggle('dark',dark);r.style.colorScheme=dark?'dark':'light';if(preset)r.dataset.theme=preset;var cw=localStorage.getItem('mellon-chat-width');if(cw==='full'||cw==='1120')r.style.setProperty('--chat-width','100%');else{var w=Number(cw);if(w===760)w=900;if(w>=660&&w<=1120)r.style.setProperty('--chat-width',w+'px');else r.style.setProperty('--chat-width','900px');}var z=Number(localStorage.getItem('mellon-interface-size'));if(z>=14&&z<=18)r.style.fontSize=z+'px';else r.style.fontSize='16px';var m=Number(localStorage.getItem('mellon-mono-size'));if(m>=11&&m<=15)r.style.setProperty('--mono-size',m+'px');else r.style.setProperty('--mono-size','13px');var wrap=localStorage.getItem('mellon-word-wrap');r.style.setProperty('--code-wrap',wrap==='false'?'pre':'pre-wrap');}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={cn(geist.variable, jetbrainsMono.variable, "dark font-sans")}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="bg-canvas font-sans text-ink antialiased selection:bg-brand-soft selection:text-ink">
        <TooltipProvider delay={180}>
          <MotionProvider>{children}</MotionProvider>
          <Toaster
            position="top-right"
            offset={60}
            mobileOffset={{ top: 56, left: 16, right: 16 }}
            closeButton
            toastOptions={{
              style: {
                background: "var(--surface)",
                color: "var(--fg)",
                border: "1px solid var(--border)",
                boxShadow: "none",
              },
            }}
          />
        </TooltipProvider>
      </body>
    </html>
  );
}
