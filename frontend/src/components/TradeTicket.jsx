// #2 Pump (buy) / Dump (sell) ticket with a live quote from GET /stocks/:symbol/quote.
import { IconCash, IconInfoCircle, IconRocket } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, maxBuyAura } from "../lib/api.js";
import { IMPACT_LABELS } from "../lib/fun.js";
import { fmtAura, fmtPct, fmtPrice, fmtShares } from "../lib/format.js";
import { memeLook } from "../lib/memes.js";
import { useStore } from "../lib/store.jsx";
import { Confetti } from "./Confetti.jsx";
import { Aura, Button, Card, ErrorNote } from "./ui.jsx";

// Sell presets are share counts; buy presets are a share of your aura balance.
const SELL_PRESETS = [1, 10, 100];
const BUY_PRESETS = [0.1, 0.25, 0.5];

// Price impact = how far this trade moves the price. Drives the meter colour.
function impactLevel(pct) {
  const a = Math.abs(pct);
  if (a < 1)
    return {
      label: IMPACT_LABELS.low,
      color: "bg-up",
      text: "text-up",
      width: Math.max(6, a * 30),
    };
  if (a < 5)
    return {
      label: IMPACT_LABELS.medium,
      color: "bg-amber-400",
      text: "text-amber-400",
      width: 30 + (a - 1) * 10,
    };
  return {
    label: IMPACT_LABELS.high,
    color: "bg-down",
    text: "text-down",
    width: Math.min(100, 70 + (a - 5) * 3),
  };
}

function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function TradeTicket({ stock, owned = 0, onTraded }) {
  const { user, aura, openAuth, afterTrade } = useStore();
  const [selectedSide, setSide] = useState("buy");
  const side = stock.delisted ? "sell" : selectedSide;
  const [inputs, setInputs] = useState({ buy: "1000", sell: "10" }); // buy: aura to spend, sell: shares
  const input = inputs[side];
  const setInput = (v) => setInputs((x) => ({ ...x, [side]: v }));
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState(null);
  const [tradeError, setTradeError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(null); // { key, text }

  const isBuy = side === "buy";
  const amount = Number(input); // aura to spend when buying, shares when selling
  const validAmount =
    Number.isFinite(amount) &&
    amount > 0 &&
    (isBuy ? amount >= 0.01 : Math.round(amount * 10000) === amount * 10000);
  const debounced = useDebounced(validAmount ? `${side}:${amount}` : null, 250);

  // Fetch a quote when the amount/side changes, and refresh it every 5 s since prices move.
  useEffect(() => {
    if (!debounced) {
      setQuote(null);
      setQuoteError(null);
      return;
    }
    let cancelled = false;
    const [s, n] = debounced.split(":");
    const load = () =>
      (s === "buy"
        ? api.quoteBuy(stock.symbol, n)
        : api.quote(stock.symbol, s, n)
      )
        .then((d) => !cancelled && (setQuote(d.quote), setQuoteError(null)))
        .catch((e) => !cancelled && (setQuote(null), setQuoteError(e.message)));
    load();
    const id = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [stock.symbol, debounced]);

  useEffect(() => setTradeError(null), [side, input]);

  const maxAmount = isBuy ? (user ? maxBuyAura(stock, aura) : 0) : owned;
  const impactPct = quote
    ? ((quote.priceAfter - quote.priceBefore) / quote.priceBefore) * 100
    : 0;
  const impact = impactLevel(impactPct);
  const cantAfford = isBuy && user && validAmount && amount > aura + 1e-9;
  const notEnoughShares = !isBuy && validAmount && amount > owned + 1e-9;

  const submit = async () => {
    if (!user) return openAuth("register");
    setBusy(true);
    setTradeError(null);
    try {
      const res = isBuy
        ? await api.buy(stock.symbol, amount)
        : await api.sell(stock.symbol, amount);
      afterTrade(res);
      setCelebrate({
        key: Date.now(),
        side,
        text: `${isBuy ? "Pumped" : "Dumped"} ${fmtShares(res.trade.shares)} ${stock.symbol}`,
        aura: res.trade.aura,
      });
      onTraded?.(res);
    } catch (e) {
      setTradeError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="relative p-5">
      {/* side switch */}
      {stock.delisted ? (
        <p className="text-sm text-ink-300">This stock has been delisted. You can still sell shares you own.</p>
      ) : (
        <div className="grid grid-cols-2 rounded-full bg-ink-800 p-1 ring-1 ring-ink-700">
          {["buy", "sell"].map((s) => (
            <button
              key={s}
              onClick={() => setSide(s)}
              title={s === "buy" ? "Buy shares" : "Sell shares"}
              className={`cursor-pointer rounded-full py-2 text-sm font-semibold capitalize transition ${
                side === s
                  ? s === "buy"
                    ? "bg-up text-ink-950"
                    : "bg-down text-white"
                  : "text-ink-400 hover:text-ink-100"
              }`}
            >
              {s === "buy" ? "Pump" : "Dump"}
            </button>
          ))}
        </div>
      )}

      {/* amount */}
      <label className="mt-5 block">
        <div className="flex items-baseline justify-between text-xs text-ink-400">
          <span>{isBuy ? "Aura to pump in" : "Shares to dump"}</span>
          {user && (
            <span>
              {isBuy ? (
                <>
                  Balance <Aura value={aura} />
                </>
              ) : (
                <>
                  You own{" "}
                  <span className="num text-ink-100">{fmtShares(owned)}</span>
                </>
              )}
            </span>
          )}
        </div>
        <div className="mt-2 flex items-center rounded-2xl bg-ink-800 ring-1 ring-ink-600 focus-within:ring-2 focus-within:ring-accent">
          {isBuy && (
            <span className="pl-4 text-2xl font-semibold text-aura">Â</span>
          )}
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className={`num w-full min-w-0 bg-transparent py-3.5 pr-4 text-2xl font-semibold outline-none ${isBuy ? "pl-1" : "pl-4"}`}
            aria-label={isBuy ? "Aura to spend" : "Number of shares to sell"}
          />
          {!isBuy && (
            <span className="pr-4 text-sm font-medium text-ink-400">
              {stock.symbol}
            </span>
          )}
        </div>
      </label>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {(isBuy ? BUY_PRESETS : SELL_PRESETS).map((n) => {
          // Buy presets fill in a share of your balance (never more than one trade allows).
          const value = isBuy ? Math.min(Math.floor(aura * n), maxAmount) : n;
          return (
            <button
              key={n}
              onClick={() =>
                isBuy && !user ? openAuth("register") : setInput(String(value))
              }
              className={`num cursor-pointer rounded-xl py-2 text-sm ring-1 transition ${
                user && amount === value
                  ? "bg-ink-700 text-ink-100 ring-ink-500"
                  : "bg-ink-800/60 text-ink-300 ring-ink-700 hover:text-ink-100"
              }`}
            >
              {isBuy ? `${n * 100}%` : n}
            </button>
          );
        })}
        <button
          onClick={() =>
            user ? setInput(String(maxAmount || 0)) : openAuth("register")
          }
          disabled={user && !maxAmount}
          className="cursor-pointer rounded-xl bg-accent-soft py-2 text-sm font-semibold text-accent ring-1 ring-accent/30 transition hover:bg-accent hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40"
          title={
            isBuy
              ? "Spend your whole balance (up to the most one trade can buy)"
              : "Fill in all the shares you own"
          }
        >
          Max
        </button>
      </div>

      {/* live quote */}
      <div className="mt-5 space-y-2.5 rounded-2xl bg-ink-950/60 p-4 text-sm ring-1 ring-ink-800">
        {isBuy ? (
          <>
            <QuoteRow label="You get">
              <span className="num font-semibold">
                {quote ? `${fmtShares(quote.shares)} ${stock.symbol}` : "—"}
              </span>
            </QuoteRow>
            <QuoteRow label="You pay, fee included">
              {quote ? (
                <Aura value={quote.aura} />
              ) : (
                <span className="text-ink-400">—</span>
              )}
            </QuoteRow>
          </>
        ) : (
          <QuoteRow label="You get">
            {quote ? (
              <Aura value={quote.aura} className="font-semibold" />
            ) : (
              <span className="text-ink-400">—</span>
            )}
          </QuoteRow>
        )}
        <QuoteRow label="Avg price per share">
          <span className="num">
            {quote ? fmtPrice(quote.pricePerShare) : "—"}
          </span>
        </QuoteRow>
        <QuoteRow label="Price after trade">
          <span className="num">
            {quote ? (
              <>
                {fmtPrice(quote.priceAfter)}{" "}
                <span className={impactPct >= 0 ? "text-up" : "text-down"}>
                  ({fmtPct(impactPct)})
                </span>
              </>
            ) : (
              "—"
            )}
          </span>
        </QuoteRow>
        <QuoteRow label="Fee">
          <span className="num">
            {quote ? `${+(quote.fee * 100).toFixed(2)}%` : "0.1%"}
          </span>
        </QuoteRow>

        {/* price impact meter */}
        <div className="pt-1.5">
          <div className="flex items-baseline justify-between text-xs">
            <span
              className="text-ink-400"
              title="The estimated percentage change in the meme’s price after this trade."
            >
              Price impact{" "}
              <IconInfoCircle size={13} className="inline -mt-0.5" />
            </span>
            <span
              className={
                quote ? "meme-text font-medium italic" : "text-ink-400"
              }
            >
              {quote ? impact.label : "—"}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${quote ? impact.color : "bg-ink-700"}`}
              style={{ width: quote ? `${impact.width}%` : "0%" }}
            />
          </div>
        </div>
      </div>

      {(quoteError || tradeError || cantAfford || notEnoughShares) && (
        <div className="mt-3">
          <ErrorNote>
            {tradeError ||
              (cantAfford &&
                `Your balance of ${fmtAura(aura)} won’t cover this purchase.`) ||
              (notEnoughShares &&
                `You own ${fmtShares(owned)} shares of ${stock.symbol}.`) ||
              quoteError}
          </ErrorNote>
        </div>
      )}

      <div className="relative mt-4">
        {celebrate && (
          <Confetti
            key={celebrate.key}
            color={
              celebrate.side === "buy" ? "var(--color-up)" : "var(--color-down)"
            }
            Icon={
              celebrate.side === "buy"
                ? IconRocket
                : memeLook(stock.symbol).Icon
            }
          />
        )}
        <Button
          variant={isBuy ? "buy" : "sell"}
          className="w-full py-3.5 text-base"
          onClick={submit}
          disabled={
            busy ||
            (user && (!validAmount || !quote || cantAfford || notEnoughShares))
          }
        >
          {!user
            ? "Sign up to trade"
            : busy
              ? "Placing trade…"
              : isBuy
                ? `Pump ${stock.symbol}${validAmount ? ` for ${fmtAura(amount)}` : ""}`
                : `Dump ${validAmount ? fmtShares(amount) : ""} ${stock.symbol}`}
        </Button>
      </div>

      {celebrate && (
        <div
          key={celebrate.key}
          className="mt-3 animate-pop-in rounded-xl bg-up/10 px-4 py-3 text-center text-sm text-up ring-1 ring-up/25"
        >
          {isBuy ? (
            <IconRocket size={16} className="inline -mt-0.5" />
          ) : (
            <IconCash size={16} className="inline -mt-0.5" />
          )}{" "}
          {celebrate.text} for{" "}
          <span className="num font-semibold">{fmtAura(celebrate.aura)}</span>
        </div>
      )}
    </Card>
  );
}

function QuoteRow({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-ink-400">{label}</span>
      {children}
    </div>
  );
}
