import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, Plus, Trash2, Pencil, Check, X } from "lucide-react";
import { useActiveProfile } from "@/lib/active-profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "sonner";


export const Route = createFileRoute("/profiles")({
  head: () => ({ meta: [{ title: "Perfiles — NutriTrack" }] }),
  component: ProfilesPage,
});

function ProfilesPage() {
  const { profiles, activeProfileId, setActiveProfileId, addProfile, removeProfile, renameProfile, loading } = useActiveProfile();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const handleAdd = async () => {
    const name = newName.trim();
    const email = newEmail.trim().toLowerCase();
    if (!name) { toast.error("Pon un nombre"); return; }
    setAdding(true);
    try {
      const created = await addProfile(name, email || undefined);
      if (created) {
        setActiveProfileId(created.id);
        setNewName("");
        setNewEmail("");
        toast.success(`Perfil "${name}" creado`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error creando perfil");
    } finally {
      setAdding(false);
    }
  };

  const handleSwitch = (id: string) => {
    setActiveProfileId(id);
    navigate({ to: "/" });
  };

  const handleDelete = async (id: string) => {
    try {
      await removeProfile(id);
      toast.success("Perfil eliminado");
      setConfirmDelete(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al eliminar");
    }
  };

  const startRename = (id: string, current: string) => {
    setEditingId(id);
    setEditingName(current);
  };
  const saveRename = async (id: string) => {
    const n = editingName.trim();
    if (!n) { toast.error("El nombre no puede estar vacío"); return; }
    await renameProfile(id, n);
    setEditingId(null);
    toast.success("Perfil renombrado");
  };

  return (
    <div className="min-h-screen pb-12">
      <header className="px-5 pt-8 pb-4 flex items-center gap-3">
        <Link to="/" className="h-10 w-10 rounded-full surface-card flex items-center justify-center">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <p className="text-xs uppercase tracking-widest text-muted-foreground">Cuenta</p>
          <h1 className="text-xl font-bold">Perfiles</h1>
        </div>
      </header>

      <div className="px-5 space-y-3">
        <p className="text-sm text-muted-foreground">
          Una cuenta, varios perfiles. Cada perfil tiene sus propios objetivos, comidas e historial.
        </p>

        {loading ? (
          <div className="flex justify-center py-10">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : (
          <div className="space-y-2.5 mt-4">
            {profiles.map((p) => {
              const active = p.id === activeProfileId;
              const isEditing = editingId === p.id;
              return (
                <div
                  key={p.id}
                  className={`surface-card rounded-2xl p-4 ${active ? "ring-2 ring-primary" : ""}`}
                >
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-base font-bold text-primary shrink-0">
                      {p.display_name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      {isEditing ? (
                        <div className="flex items-center gap-2">
                          <Input
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="h-9 bg-surface-elevated"
                            autoFocus
                          />
                          <button onClick={() => saveRename(p.id)} className="h-9 w-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
                            <Check className="h-4 w-4" />
                          </button>
                          <button onClick={() => setEditingId(null)} className="h-9 w-9 rounded-lg surface-card flex items-center justify-center">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-1.5">
                            <p className="font-semibold truncate">{p.display_name}</p>
                            
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {p.is_primary ? "Perfil principal" : "Perfil adicional"}
                            {active && " · Activo"}
                          </p>
                        </>
                      )}
                    </div>
                    {!isEditing && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => startRename(p.id, p.display_name)}
                          className="h-9 w-9 rounded-lg surface-card flex items-center justify-center text-muted-foreground hover:text-foreground"
                          aria-label="Renombrar"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {!p.is_primary && (
                          <button
                            onClick={() => setConfirmDelete(p.id)}
                            className="h-9 w-9 rounded-lg surface-card flex items-center justify-center text-muted-foreground hover:text-destructive"
                            aria-label="Eliminar"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {!active && !isEditing && (
                    <Button
                      onClick={() => handleSwitch(p.id)}
                      variant="outline"
                      className="w-full mt-3 h-10 rounded-xl bg-surface-elevated text-sm"
                    >
                      Cambiar a este perfil
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="surface-card rounded-2xl p-4 mt-5">
          <p className="text-xs uppercase tracking-widest text-muted-foreground mb-2">Añadir nuevo perfil</p>
          <div className="space-y-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nombre (ej. Pau)"
              className="h-11 bg-surface-elevated"
            />
            <Input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email (opcional)"
              className="h-11 bg-surface-elevated"
            />
            <Button
              onClick={handleAdd}
              disabled={adding}
              className="w-full h-11 bg-primary text-primary-foreground rounded-xl gap-1.5"
            >
              <Plus className="h-4 w-4" /> Añadir perfil
            </Button>
          </div>
        </div>
      </div>

      {/* Confirmación de borrado */}
      <Dialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <DialogContent className="rounded-3xl border-border bg-surface-elevated max-w-sm">
          <div className="text-center pt-2">
            <div className="text-5xl mb-3">🗑️</div>
            <h2 className="text-lg font-bold mb-2">¿Eliminar perfil?</h2>
            <p className="text-sm text-muted-foreground mb-5">
              Se borrarán todas las comidas, actividad e historial de este perfil. Esta acción no se puede deshacer.
            </p>
            <Button
              onClick={() => confirmDelete && handleDelete(confirmDelete)}
              className="w-full h-12 bg-destructive text-destructive-foreground rounded-xl font-semibold"
            >
              Sí, eliminar
            </Button>
            <Button
              onClick={() => setConfirmDelete(null)}
              variant="ghost"
              className="w-full mt-2 h-10 rounded-xl text-muted-foreground"
            >
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
