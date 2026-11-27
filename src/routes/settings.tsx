import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { ArrowLeft, Cloud, Download, KeyRound, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getGeminiKey, setGeminiKey } from "@/lib/gemini";
import {
  backupToGitHub, downloadBackupFile, getGhConfig, getLastBackup,
  restoreFromFile, restoreFromGitHub, setGhConfig,
} from "@/lib/backup";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
});

function fmt(iso: string | null) {
  return iso ? new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" }) : "nunca";
}

function SettingsPage() {
  const [key, setKey] = useState(getGeminiKey());
  const [gh, setGh] = useState(getGhConfig());
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState(getLastBackup());
  const fileRef = useRef<HTMLInputElement>(null);

  const run = async (name: string, fn: () => Promise<void>, ok: string, reload = false) => {
    setBusy(name);
    try {
      await fn();
      setLast(getLastBackup());
      toast.success(ok);
      if (reload) setTimeout(() => location.reload(), 800);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Algo falló");
    } finally {
      setBusy(null);
    }
  };

  const saveGh = () => { setGhConfig(gh); toast.success("Ajustes de GitHub guardados"); };

  return (
    <div className="min-h-screen pb-16">
      <header className="px-5 pt-8 pb-4 flex items-center gap-3">
        <Link to="/" className="h-10 w-10 rounded-full surface-card flex items-center justify-center" aria-label="Volver">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-2xl font-bold">Ajustes</h1>
      </header>

      <div className="px-5 space-y-5 max-w-md mx-auto">
        {/* Gemini */}
        <section className="surface-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4 text-primary" /> Clave de Gemini (IA)</div>
          <p className="text-xs text-muted-foreground">
            Se guarda solo en este móvil. Créala gratis en aistudio.google.com/apikey. Sirve para analizar fotos y calcular macros y kcal de entrenos.
          </p>
          <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="AIza…" autoComplete="off" className="bg-input border-border" />
          <Button onClick={() => { setGeminiKey(key); toast.success("Clave guardada"); }} className="w-full bg-primary text-primary-foreground">Guardar clave</Button>
        </section>

        {/* GitHub backup */}
        <section className="surface-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 font-semibold"><Cloud className="h-4 w-4 text-primary" /> Copia en GitHub (privado)</div>
          <p className="text-xs text-muted-foreground">
            Sube tus datos a un repositorio <b>privado</b> tuyo. Si cambias de móvil, los recuperas aquí. Última copia: <b>{fmt(last)}</b>.
          </p>
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Repositorio (usuario/nombre)</Label>
            <Input value={gh.repo} onChange={(e) => setGh({ ...gh, repo: e.target.value })} placeholder="martasalva16/nutritrack-datos" className="mt-1.5 bg-input border-border" autoCapitalize="none" />
          </div>
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">Token de GitHub</Label>
            <Input type="password" value={gh.token} onChange={(e) => setGh({ ...gh, token: e.target.value })} placeholder="github_pat_…" className="mt-1.5 bg-input border-border" autoComplete="off" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={gh.auto} onChange={(e) => setGh({ ...gh, auto: e.target.checked })} />
            Copia automática tras cada cambio
          </label>
          <Button variant="outline" onClick={saveGh} className="w-full">Guardar ajustes de GitHub</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={!!busy} onClick={() => { setGhConfig(gh); run("up", backupToGitHub, "Copia subida a GitHub"); }} className="bg-primary text-primary-foreground gap-2">
              <Upload className="h-4 w-4" /> {busy === "up" ? "Subiendo…" : "Subir copia"}
            </Button>
            <Button disabled={!!busy} variant="outline" className="gap-2"
              onClick={() => {
                if (!confirm("Esto REEMPLAZA los datos de este móvil por los de GitHub. ¿Seguro?")) return;
                setGhConfig(gh);
                run("down", restoreFromGitHub, "Datos restaurados", true);
              }}>
              <Download className="h-4 w-4" /> {busy === "down" ? "Bajando…" : "Restaurar"}
            </Button>
          </div>
        </section>

        {/* File backup */}
        <section className="surface-card rounded-2xl p-4 space-y-3">
          <div className="font-semibold">Copia en archivo</div>
          <p className="text-xs text-muted-foreground">Guarda un archivo .json en el móvil (por ejemplo en iCloud o Drive) o restáuralo desde uno.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => { downloadBackupFile(); setLast(getLastBackup()); }}>Descargar copia</Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>Restaurar archivo</Button>
          </div>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (!confirm("Esto REEMPLAZA los datos de este móvil por los del archivo. ¿Seguro?")) return;
              run("file", () => restoreFromFile(f), "Datos restaurados", true);
            }} />
        </section>

        <Link to="/account" className="block text-center text-sm text-muted-foreground underline">Editar mi perfil y objetivos</Link>
      </div>
    </div>
  );
}
