import { Outlet, Link, createRootRoute } from "@tanstack/react-router";
import { ActiveProfileProvider } from "@/lib/active-profile";
import { AuthProvider } from "@/lib/auth";
import { TrialProvider } from "@/lib/trial";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-gradient-primary">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Página no encontrada</h2>
        <Link
          to="/"
          className="mt-6 inline-flex items-center justify-center rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
        >
          Volver al inicio
        </Link>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootComponent() {
  return (
    <AuthProvider>
      <ActiveProfileProvider>
        <TrialProvider>
          <Outlet />
          <Toaster />
        </TrialProvider>
      </ActiveProfileProvider>
    </AuthProvider>
  );
}
