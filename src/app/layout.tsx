import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MotionProvider } from "@/components/effects/MotionProvider";
import "./globals.css";
import { presetStyles } from "@/lib/theme-presets";
import { cn } from "@/lib/utils";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "Mellon",
  description:
    "Mellon turns your coding agent or local model into a tutor for code, papers, and technical concepts.",
  applicationName: "Mellon",
  openGraph: {
    title: "Mellon",
    description:
      "Mellon turns your coding agent or local model into a tutor for code, papers, and technical concepts.",
    images: [
      {
        url: "/brand/open-graph.png",
        width: 1200,
        height: 630,
        alt: "Mellon asks a learner to predict lookup cost for three names in a Python hash table.",
      },
    ],
  },
};

export const viewport: Viewport = {
  colorScheme: "dark light",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAFBF7" },
    { media: "(prefers-color-scheme: dark)", color: "#090B0E" },
  ],
  viewportFit: "cover",
};

const themeInitScript = `(function(){try{var r=document.documentElement,mode=localStorage.getItem('mellon-theme')||localStorage.getItem('learnharness-theme')||'light',storedPreset=localStorage.getItem('mellon-preset'),preset=(!storedPreset||storedPreset==='t3')?'mellon':storedPreset,dark=mode==='dark'||(mode==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);r.classList.toggle('dark',dark);r.style.colorScheme=dark?'dark':'light';if(preset)r.dataset.theme=preset;if(preset&&preset.indexOf('custom:')===0){var ct=JSON.parse(localStorage.getItem('mellon-custom-themes')||'[]');for(var i=0;i<ct.length;i++){if(ct[i]&&ct[i].id===preset){if(ct[i].line)r.style.setProperty('--line-base',ct[i].line);if(ct[i].muted)r.style.setProperty('--fg-muted',ct[i].muted);if(ct[i].message)r.style.setProperty('--message-bg',ct[i].message);if(ct[i].canvas)r.style.setProperty('--bg',ct[i].canvas);if(ct[i].surface)r.style.setProperty('--surface',ct[i].surface);if(ct[i].foreground)r.style.setProperty('--fg',ct[i].foreground);if(ct[i].brand)r.style.setProperty('--brand',ct[i].brand);if(ct[i].canvas)r.style.setProperty('--brand-contrast',ct[i].canvas);if(ct[i].sidebar)r.style.setProperty('--sidebar',ct[i].sidebar);break;}}}var rawC=localStorage.getItem('mellon-contrast');var c=rawC!==null&&rawC.trim()!==''?Number(rawC):70;if(c>0&&isFinite(c)){r.style.setProperty('--contrast-target',c<100?'var(--bg)':'var(--fg)');r.style.setProperty('--contrast-mix',Math.abs(c-100)+'%');}var rawG=localStorage.getItem('mellon-glass');var g=rawG!==null&&rawG.trim()!==''?Number(rawG):59;if(g>=0&&g<=100)r.style.setProperty('--glass-opacity',String(g/100));var rad=localStorage.getItem('mellon-radius')||'rounded';var rm={sharp:'0.25rem',balanced:'0.5rem',rounded:'0.85rem'};if(rad&&rm[rad])r.style.setProperty('--radius',rm[rad]);var den=localStorage.getItem('mellon-density');if(den==='compact'||den==='comfortable'||den==='spacious')r.dataset.density=den;var rf=localStorage.getItem('mellon-reading-font')||'system';var rfm={system:"system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",serif:"Georgia,'Iowan Old Style','Palatino Linotype',serif",charter:"Charter,'Bitstream Charter','Sitka Text',Cambria,Georgia,serif",mono:"var(--font-geist-mono),ui-monospace,SFMono-Regular,Menlo,monospace"};if(rf==='custom'){var cf=(localStorage.getItem('mellon-custom-reading-font')||'').trim().replace(/[;{}]/g,'');if(cf)r.style.setProperty('--font-reading',cf+",var(--font-geist-sans),system-ui,sans-serif");if(!document.getElementById('mellon-custom-fonts-css')){var l=document.createElement('link');l.id='mellon-custom-fonts-css';l.rel='stylesheet';l.href='/api/fonts/css';document.head.appendChild(l);}}else if(rf&&rfm[rf])r.style.setProperty('--font-reading',rfm[rf]);if(localStorage.getItem('mellon-show-minimap')==='false')r.dataset.hideMinimap='true';if(localStorage.getItem('mellon-reduce-motion')==='true')r.dataset.reduceMotion='true';var cl=localStorage.getItem('mellon-chat-layout');if(cl==='notebook'||cl==='rail'||cl==='transcript')r.dataset.chatLayout=cl;var cw=localStorage.getItem('mellon-chat-width');if(!cw||cw==='full'||cw==='1120')r.style.setProperty('--chat-width','100%');else{var w=Number(cw);if(w===760)w=900;if(w>=660&&w<=1120)r.style.setProperty('--chat-width',w+'px');else r.style.setProperty('--chat-width','100%');}var z=Number(localStorage.getItem('mellon-interface-size'));if(z>=14&&z<=18)r.style.fontSize=z+'px';else r.style.fontSize='16px';var m=Number(localStorage.getItem('mellon-mono-size'));if(m>=11&&m<=15)r.style.setProperty('--mono-size',m+'px');else r.style.setProperty('--mono-size','13px');var wrap=localStorage.getItem('mellon-word-wrap');r.style.setProperty('--code-wrap',wrap==='false'?'pre':'pre-wrap');}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="mellon"
      className={cn(inter.variable, ibmPlexMono.variable, "font-sans")}
      suppressHydrationWarning
    >
      <head>
        <style>{presetStyles}</style>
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
