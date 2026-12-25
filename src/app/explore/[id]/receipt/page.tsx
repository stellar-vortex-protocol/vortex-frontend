import type { Metadata } from "next";
import ReceiptClient from "./ReceiptClient";

export const metadata: Metadata = {
  title: "Intent Receipt",
  description: "Printable receipt for a filled Vortex swap intent.",
};

// Server Component shell; the client fetches a receipt projection (not the full intent record).
export default function ReceiptPage({ params }: { params: { id: string } }) {
  return <ReceiptClient id={params.id} />;
}
