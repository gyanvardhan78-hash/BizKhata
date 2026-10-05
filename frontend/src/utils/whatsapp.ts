// Opens WhatsApp with a ready-made message. 10-digit Indian numbers get +91 added.
export const whatsappLink = (phone: string | null | undefined, text: string) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
};
