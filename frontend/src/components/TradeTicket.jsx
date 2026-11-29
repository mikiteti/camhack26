// #2 Pump (buy) / Dump (sell) ticket with a live quote from GET /stocks/:symbol/quote.
import { IconCash, IconInfoCircle, IconRocket } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, maxBuyAura, sellPayout } from "../lib/api.js";
import { IMPACT_LABELS } from "../lib/fun.js";
import { fmtAura, fmtPct, fmtPrice, fmtShares } from "../lib/format.js";
import { memeLook } from "../lib/memes.js";
import { useStore } from "../lib/store.jsx";
import { Confetti } from "./Confetti.jsx";
import { ShortTicket } from "./Shorts.jsx";
import { Aura, Button, Card, ErrorNote } from "./ui.jsx";
import { noAutofill } from '../lib/autofill.js'

// Presets are a share of your balance (pump) or of your position's value (dump).
const PRESETS = [0.1, 0.25, 0.5];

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
  const [inputs, setInputs] = useState({ buy: "1000", sell: "100" }); // aura to spend / aura to get back
  const input = inputs[side];
  const setInput = (v) => setInputs((x) => ({ ...x, [side]: v }));
  const [quote, setQuote] = useState(null);
  const [quoteError, setQuoteError] = useState(null);
  const [tradeError, setTradeError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [celebrate, setCelebrate] = useState(null); // { key, text }

  const isBuy = side === "buy";
  const isShort = side === "short";
  // Both sides are in aura: what you pump in, or what you want back from a dump.
  const amount = Number(input);
  const validAmount = Number.isFinite(amount) && amount >= 0.01;
  // Max on the dump side sells an exact number of shares (your whole position, or the per-trade
  // limit), so nothing is left behind. Typing a number switches back to selling by aura.
  const [exactShares, setExactShares] = useState(null);
  // Which preset button was pressed (0.1, 0.25, 0.5 or "max"). Highlighting goes by this, not by
  // the amount, because the per-trade limit can make several presets land on the same amount.
  const [picked, setPicked] = useState(null);
  const debounced = useDebounced(
    !isShort && validAmount ? (!isBuy && exactShares ? `shares:${exactShares}` : `${side}:${amount}`) : null,
    250,
  );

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
        : s === "shares"
          ? api.quote(stock.symbol, "sell", n)
          : api.quoteSellAura(stock.symbol, n)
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
  useEffect(() => setExactShares(null), [side, stock.symbol, owned]);
  useEffect(() => setPicked(null), [side, stock.symbol]);

  // Dump side: what your position is worth if sold now, and the most one trade can sell.
  const maxSellShares = Math.min(owned, stock.maxTradeShares ?? owned);
  const positionValue = sellPayout(stock, owned);
  const maxAmount = isBuy
    ? user ? maxBuyAura(stock, aura) : 0
    : Math.floor(sellPayout(stock, maxSellShares) * 100) / 100;
  const impactPct = quote
    ? ((quote.priceAfter - quote.priceBefore) / quote.priceBefore) * 100
    : 0;
  const impact = impactLevel(impactPct);
  const cantAfford = isBuy && user && validAmount && amount > aura + 1e-9;
  const notEnoughShares = !isBuy && validAmount && !exactShares && amount > positionValue + 0.01;

  const submit = async () => {
    if (!user) return openAuth("register");
    setBusy(true);
    setTradeError(null);
    try {
      const res = isBuy
        ? await api.buy(stock.symbol, amount)
        : await api.sell(stock.symbol, exactShares ? { shares: exactShares } : { aura: amount });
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
        <div className="grid grid-cols-3 rounded-full bg-ink-800 p-1 ring-1 ring-ink-700">
          {["buy", "sell", "short"].map((s) => (
            <button
              key={s}
              onClick={() => setSide(s)}
              title={s === "buy" ? "Buy shares" : s === "sell" ? "Sell shares" : "Open a short position"}
              className={`cursor-pointer rounded-full py-2 text-sm font-semibold capitalize transition ${
                side === s
                  ? s === "buy"
                    ? "bg-up text-ink-950"
                    : "bg-down text-white"
                  : "text-ink-400 hover:text-ink-100"
              }`}
            >
              {s === "buy" ? "Pump" : s === "sell" ? "Dump" : "Short"}
            </button>
          ))}
        </div>
      )}

      {isShort ? <ShortTicket key={stock.symbol} stock={stock} onTraded={onTraded} /> : <>
      {/* amount */}
      <label className="mt-5 block">
        <div className="flex items-baseline justify-between text-xs text-ink-400">
          <span>{isBuy ? "Aura to pump in" : "Aura to get back"}</span>
          {user && (
            <span>
              {isBuy ? (
                <>
                  Balance <Aura value={aura} />
                </>
              ) : (
                <>
                  Position <Aura value={positionValue} />
                </>
              )}
            </span>
          )}
        </div>
        <div className="mt-2 flex items-center rounded-2xl bg-ink-800 ring-1 ring-ink-600 focus-within:ring-2 focus-within:ring-accent">
          <span className="pl-4 text-2xl font-semibold text-aura">Â</span>
          <input
            {...noAutofill}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setExactShares(null);
              setPicked(null);
            }}
            className="num w-full min-w-0 bg-transparent py-3.5 pl-1 pr-4 text-2xl font-semibold outline-none"
            aria-label={isBuy ? "Aura to spend" : "Aura to get back"}
          />
        </div>
      </label>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {PRESETS.map((n) => {
          // A share of your balance or position, never more than one trade allows.
          const base = isBuy ? aura : positionValue;
          const value = Math.min(Math.floor(base * n * 100) / 100, maxAmount);
          const capped = user && Math.floor(base * n * 100) / 100 > maxAmount;
          return (
            <button
              key={n}
              disabled={user && !isBuy && !value}
              onClick={() => {
                if (!user) return openAuth("register");
                setInput(String(value));
                setExactShares(null);
                setPicked(n);
              }}
              title={capped ? `${n * 100}% is more than one trade allows, so this is capped at ${fmtAura(maxAmount)}` : undefined}
              className={`num cursor-pointer rounded-xl py-2 text-sm ring-1 transition disabled:cursor-not-allowed disabled:opacity-40 ${
                user && picked === n
                  ? "bg-ink-700 text-ink-100 ring-ink-500"
                  : "bg-ink-800/60 text-ink-300 ring-ink-700 hover:text-ink-100"
              }`}
            >
              {`${n * 100}%`}
            </button>
          );
        })}
        <button
          onClick={() => {
            if (!user) return openAuth("register");
            setInput(String(maxAmount || 0));
            setExactShares(!isBuy && maxSellShares > 0 ? maxSellShares : null);
            setPicked("max");
          }}
          disabled={user && !maxAmount}
          className="cursor-pointer rounded-xl bg-accent-soft py-2 text-sm font-semibold text-accent ring-1 ring-accent/30 transition hover:bg-accent hover:text-ink-950 disabled:cursor-not-allowed disabled:opacity-40"
          title={
            isBuy
              ? "Spend your whole balance (up to the most one trade can buy)"
              : "Dump your whole position (up to the most one trade can sell)"
          }
        >
          Max
        </button>
      </div>
      {user && typeof picked === "number" && Math.floor((isBuy ? aura : positionValue) * picked * 100) / 100 > maxAmount && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-400">
          <IconInfoCircle size={13} className="mt-0.5 shrink-0" />
          <span>
            {picked * 100}% of your {isBuy ? "balance" : "position"} would be{" "}
            {fmtAura(Math.floor((isBuy ? aura : positionValue) * picked * 100) / 100)}, but one trade can move at most{" "}
            {fmtAura(maxAmount)}, so it’s capped there.
          </span>
        </p>
      )}

      {/* live quote */}
      <div className="mt-5 space-y-2.5 rounded-2xl bg-ink-950/60 p-4 text-sm ring-1 ring-ink-800">
        {isBuy ? (
          <>
            <QuoteRow label="You get (whole shares)">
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
          <>
            <QuoteRow label="You sell (whole shares)">
              <span className="num font-semibold">
                {quote ? `${fmtShares(quote.shares)} ${stock.symbol}` : "—"}
              </span>
            </QuoteRow>
            <QuoteRow label="You get, fee included">
              {quote ? (
                <Aura value={quote.aura} />
              ) : (
                <span className="text-ink-400">—</span>
              )}
            </QuoteRow>
          </>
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
                (owned > 0
                  ? `Your ${fmtShares(owned)} ${stock.symbol} would pay out about ${fmtAura(positionValue)}.`
                  : `You don’t own any ${stock.symbol}.`)) ||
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
                ? `Pump ${stock.symbol}${validAmount ? ` for ${fmtAura(quote?.aura ?? amount)}` : ""}`
                : `Dump ${stock.symbol}${validAmount ? ` for ${fmtAura(quote?.aura ?? amount)}` : ""}`}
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
      </>}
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
