const origin = "https://www.facebook.com";

function videoUrl(location, base) {
  const target = new URL(location, base);
  if (!["www.facebook.com", "facebook.com", "m.facebook.com", "web.facebook.com"].includes(target.hostname)) return null;

  const reel = target.pathname.match(/^\/reel\/(\d+)\/?$/);
  if (reel) return origin + "/reel/" + reel[1] + "/";
  const video = target.pathname.match(/\/videos\/(\d+)\/?$/)?.[1]
    ?? (/^\/(?:watch\/?|video\.php)$/.test(target.pathname) ? target.searchParams.get("v") : null);
  return video && /^\d+$/.test(video) ? origin + "/watch/?v=" + video : null;
}

export default async function handler(req, res) {
  if (req.method !== "GET") return res.setHeader("Allow", "GET").status(405).end();
  const { share } = req.query;
  if (typeof share !== "string" || !/^[rv]\/[A-Za-z0-9_-]{1,128}$/.test(share)) {
    return res.status(400).end();
  }
  const source = origin + "/share/" + share + "/";
  try {
    const response = await fetch(source, {
      method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(6000),
    });
    const location = response.headers.get("location");
    const url = response.status >= 300 && response.status < 400 && location && videoUrl(location, source);
    if (url) return res.status(200).json({ url });
  } catch {
    // The caller can still try the original link with its configured engine.
  }
  return res.status(422).json({ url: null });
}
