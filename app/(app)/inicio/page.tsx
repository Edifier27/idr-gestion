import { redirect } from "next/navigation";
import { auth } from "@/auth";

// Pantalla de entrada después del login: el admin va a "Para hoy" (lo que
// necesita su acción ya); el operador, a su tablero.
export default async function Inicio() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  redirect(session.user.rol === "admin" ? "/admin/hoy" : "/panel");
}
