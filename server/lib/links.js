const enc = encodeURIComponent;

export const mapsSearch = (...parts) =>
  `https://www.google.com/maps/search/?api=1&query=${enc(parts.filter(Boolean).join(', '))}`;

export const fmtDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

// Booking/search links for getting from A to B. These are search pages, prices are on the provider's site.
export function bookingLinks(from, to, date) {
  const d = fmtDate(date);
  return [
    {
      mode: 'flight',
      label: 'Google Flights',
      url: `https://www.google.com/travel/flights?q=${enc(`Flights from ${from} to ${to}${d ? ` on ${d}` : ''}`)}`,
    },
    { mode: 'flight', label: 'Skyscanner', url: 'https://www.skyscanner.co.in/' },
    { mode: 'train', label: 'IRCTC (India)', url: 'https://www.irctc.co.in/nget/train-search' },
    { mode: 'train', label: 'Trainline (Europe/UK)', url: 'https://www.thetrainline.com/' },
    { mode: 'bus', label: 'redBus', url: 'https://www.redbus.in/' },
    {
      mode: 'car',
      label: 'Driving route (Google Maps)',
      url: `https://www.google.com/maps/dir/?api=1&origin=${enc(from)}&destination=${enc(to)}&travelmode=driving`,
    },
    { mode: 'car', label: 'Self-drive rental (Zoomcar)', url: 'https://www.zoomcar.com/' },
  ];
}
