import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export default async function Home() {
  const { profile } = await getSession();
  // Staff land on Deliveries (the Dashboard is a tab); drivers on their own app.
  redirect(profile.role === "driver" ? "/driver" : "/deliveries");
}
