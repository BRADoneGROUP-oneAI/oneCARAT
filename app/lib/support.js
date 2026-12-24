// Ways for a merchant to reach us for help with setup. Each is set as an
// environment variable and left out of the app when it is blank.

const SETUP_MESSAGE =
  "Hi, I would like help setting up BRAD NEXTGEN Live Gold Rates on my store";

// SUPPORT_WHATSAPP is a number with its country code, in any format
// ("+91 98765 43210"). SUPPORT_CALL_URL is a booking page link or a phone
// number. Setup call requests are emailed to SUPPORT_EMAIL, or to our
// address when it is not set.
export const SUPPORT_EMAIL = "connect@bradonegroup.com";

export function supportLinks(
  { whatsapp, call, email = SUPPORT_EMAIL } = {},
  shop = "",
) {
  const links = {};
  const address = String(email ?? "").trim();
  if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(address)) {
    const subject = "Book a setup call";
    const body = [
      "Hi,",
      "",
      "I would like to book a setup call for BRAD NEXTGEN Live Gold Rates.",
      ...(shop ? [`Store: ${shop}`] : []),
      "Times that suit me:",
    ].join("\n");
    // The admin runs the app in a frame that blocks mailto links, so the
    // button opens Gmail's compose window in a new tab; the address is shown
    // too, for other email apps.
    links.emailAddress = address;
    links.email = `https://mail.google.com/mail/?${new URLSearchParams({
      view: "cm",
      fs: "1",
      to: address,
      su: subject,
      body,
    })}`;
  }
  const digits = String(whatsapp ?? "").replace(/\D/g, "");
  if (digits.length >= 8 && digits.length <= 15) {
    const text = shop ? `${SETUP_MESSAGE} (${shop}).` : `${SETUP_MESSAGE}.`;
    links.whatsapp = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  }
  const booking = String(call ?? "").trim();
  if (/^https:\/\/\S+$/i.test(booking)) {
    links.call = booking;
  } else {
    const phone = booking.replace(/[^\d+]/g, "");
    if (phone.replace(/\D/g, "").length >= 8) links.call = `tel:${phone}`;
  }
  return links;
}
