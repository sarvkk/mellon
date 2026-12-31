import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MotionProvider } from "@/components/effects/MotionProvider";
import "./globals.css";
import { DEFAULT_BORDER_CONTRAST, presetStyles, THEME_PRESETS } from "@/lib/theme-presets";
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

const description =
  "Mellon turns your coding agent or local model into a tutor for code, papers, and technical concepts.";

export const metadata: Metadata = {
  title: "Mellon",
  description,
  applicationName: "Mellon",
  openGraph: {
    title: "Mellon",
    description,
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

// Apply saved colors before hydration, including when Settings is never opened.
const themeInitScript = `(function(){try{
  var r = document.documentElement;
  var mode = localStorage.getItem('mellon-theme') || localStorage.getItem('learnharness-theme') || 'light';
  var dark = mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  var preset = localStorage.getItem('mellon-preset');
  var builtins = ${JSON.stringify(THEME_PRESETS.map(({ id }) => id))};
  r.dataset.theme = builtins.includes(preset) ? preset : 'mellon';
  if (preset && preset.startsWith('custom:')) {
    var themes = [];
    try { themes = JSON.parse(localStorage.getItem('mellon-custom-themes') || '[]'); } catch(e) {}
    var custom = Array.isArray(themes) && themes.find(function(t){ return t && t.id === preset; });
    if (custom && custom.canvas && custom.brand) {
      function ink(hex) {
        var channels = [1, 3, 5].map(function(i){
          var c = parseInt(hex.slice(i, i + 2), 16) / 255;
          return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        var y = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
        return 1.05 / (y + 0.05) >= (y + 0.05) / 0.05 ? '#ffffff' : '#000000';
      }
      dark = ink(custom.canvas) === '#ffffff';
      r.dataset.theme = preset;
      var colors = {
        '--bg': custom.canvas, '--surface': custom.surface, '--sidebar': custom.sidebar,
        '--fg': custom.foreground, '--fg-muted': custom.muted, '--message-bg': custom.message,
        '--line-base': custom.line, '--brand': custom.brand, '--brand-contrast': ink(custom.brand)
      };
      Object.keys(colors).forEach(function(key){ if (colors[key]) r.style.setProperty(key, colors[key]); });
    }
  }
  r.classList.toggle('dark', dark);
  r.style.colorScheme = dark ? 'dark' : 'light';
  var rawC=localStorage.getItem('mellon-contrast');var c=rawC!==null&&rawC.trim()!==''?Number(rawC):${DEFAULT_BORDER_CONTRAST};if(c>0&&isFinite(c)){r.style.setProperty('--contrast-target',c<100?'var(--bg)':'var(--fg)');r.style.setProperty('--contrast-mix',Math.abs(c-100)+'%');}var rawG=localStorage.getItem('mellon-glass');var g=rawG!==null&&rawG.trim()!==''?Number(rawG):59;if(g>=0&&g<=100)r.style.setProperty('--glass-opacity',String(g/100));var rad=localStorage.getItem('mellon-radius')||'rounded';var rm={sharp:'0.25rem',balanced:'0.5rem',rounded:'0.85rem'};if(rad&&rm[rad])r.style.setProperty('--radius',rm[rad]);var den=localStorage.getItem('mellon-density');if(den==='compact'||den==='comfortable'||den==='spacious')r.dataset.density=den;var rf=localStorage.getItem('mellon-reading-font')||'system';var rfm={system:"system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",serif:"Georgia,'Iowan Old Style','Palatino Linotype',serif",charter:"Charter,'Bitstream Charter','Sitka Text',Cambria,Georgia,serif",mono:"var(--font-geist-mono),ui-monospace,SFMono-Regular,Menlo,monospace"};if(rf==='custom'){var cf=(localStorage.getItem('mellon-custom-reading-font')||'').trim().replace(/[;{}]/g,'');if(cf)r.style.setProperty('--font-reading',cf+",var(--font-geist-sans),system-ui,sans-serif");if(!document.getElementById('mellon-custom-fonts-css')){var l=document.createElement('link');l.id='mellon-custom-fonts-css';l.rel='stylesheet';l.href='/api/fonts/css';document.head.appendChild(l);}}else if(rf&&rfm[rf])r.style.setProperty('--font-reading',rfm[rf]);if(localStorage.getItem('mellon-show-minimap')==='false')r.dataset.hideMinimap='true';if(localStorage.getItem('mellon-reduce-motion')==='true')r.dataset.reduceMotion='true';var cl=localStorage.getItem('mellon-chat-layout');if(cl==='notebook'||cl==='rail'||cl==='transcript')r.dataset.chatLayout=cl;var cw=localStorage.getItem('mellon-chat-width');if(!cw||cw==='full'||cw==='1120')r.style.setProperty('--chat-width','100%');else{var w=Number(cw);if(w===760)w=900;if(w>=660&&w<=1120)r.style.setProperty('--chat-width',w+'px');else r.style.setProperty('--chat-width','100%');}var z=Number(localStorage.getItem('mellon-interface-size'));if(z>=14&&z<=18)r.style.fontSize=z+'px';else r.style.fontSize='16px';var m=Number(localStorage.getItem('mellon-mono-size'));if(m>=11&&m<=15)r.style.setProperty('--mono-size',m+'px');else r.style.setProperty('--mono-size','13px');var wrap=localStorage.getItem('mellon-word-wrap');r.style.setProperty('--code-wrap',wrap==='false'?'pre':'pre-wrap');}catch(e){}})();`;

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
