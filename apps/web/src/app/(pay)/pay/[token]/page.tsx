import { notFound } from "next/navigation";

// No token resolves until the payment page reads the sale (build plan 0.8).
export default function PaymentPage(): never {
  notFound();
}
