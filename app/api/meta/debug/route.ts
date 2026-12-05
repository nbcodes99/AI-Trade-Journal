import { getMetaAccount, probeAccountInfo, probeRegion } from "@/lib/metaapi";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);

    const accountId = url.searchParams.get("accountId");

    if (!accountId) {
      return Response.json({ error: "Missing accountId" }, { status: 400 });
    }

    const account = await getMetaAccount(accountId);

    console.log("ACCOUNT KEYS", Object.keys(account));

    const detectedRegion = await probeRegion(accountId).catch((err) => ({
      error: err?.message,
    }));

    const london = await probeAccountInfo(accountId, "london").catch((err) => ({
      error: err?.message,
    }));

    const newYork = await probeAccountInfo(accountId, "new-york").catch(
      (err) => ({
        error: err?.message,
      }),
    );

    const singapore = await probeAccountInfo(accountId, "singapore").catch(
      (err) => ({
        error: err?.message,
      }),
    );

    const sydney = await probeAccountInfo(accountId, "sydney").catch((err) => ({
      error: err?.message,
    }));

    const tokyo = await probeAccountInfo(accountId, "tokyo").catch((err) => ({
      error: err?.message,
    }));

    return Response.json({
      account,
      detectedRegion,
      regions: {
        london,
        "new-york": newYork,
        singapore,
        sydney,
        tokyo,
      },
    });
  } catch (err: any) {
    return Response.json(
      {
        error: err?.message,
      },
      {
        status: 500,
      },
    );
  }
}
