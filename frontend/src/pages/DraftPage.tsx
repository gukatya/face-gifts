import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { api } from "../services/api";
import { useAuth } from "../contexts/AuthContext";
import type { Event, EventLogEntry, GiftSet, GiftItem, Nomination } from "../types";
import type { PigmentWithSettings, ConsumableWithSettings } from "../types/catalog";

const _TRANSLIT: Record<string, string> = {
  а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",и:"i",й:"i",
  к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",
  х:"h",ц:"ts",ч:"ch",ш:"sh",щ:"sh",ъ:"",ы:"i",ь:"",э:"e",ю:"u",я:"a",
};
function _translit(s: string): string {
  return s.toLowerCase().split("").map((c) => _TRANSLIT[c] ?? c).join("");
}
function _catalogMatch(text: string, tokens: string[]): boolean {
  const norm = text.toLowerCase();
  const normT = _translit(text);
  return tokens.every((tok) => {
    const t = tok.toLowerCase();
    const tT = _translit(tok);
    return norm.includes(t) || normT.includes(tT) || norm.includes(tT) || normT.includes(t);
  });
}

const PLACE_LABELS: Record<string, string> = {
  "1": "1 место",
  "2": "2 место",
  "3": "3 место",
  "гран-при": "Гран-при",
  "розыгрыш": "Розыгрыш",
  "участник": "Участник",
  "набор": "Набор",
};

const LEVEL_COLORS: Record<string, string> = {
  Скромный: "bg-black/8 text-black/50",
  Нормальный: "bg-luxe-silver text-black/60",
  Хороший: "bg-luxe-black text-white",
  "Гран-при": "bg-luxe-black text-white",
};

const SKU_BADGE: Record<string, string> = {
  pigment: "bg-black/10 text-black/60",
  sample: "bg-luxe-silver text-black/70",
  certificate: "bg-black/5 text-black/50",
  consumable: "bg-black/5 text-black/40",
};

const SKU_LABEL: Record<string, string> = {
  pigment: "Пигмент",
  sample: "Мини-сэт",
  certificate: "Сертификат",
  consumable: "Расходник",
};

type CatalogEntry = {
  sku_id: number;
  sku_type: "pigment" | "consumable" | "sample" | "certificate";
  name: string;
  line?: string;
  zone?: string;
  category?: string;
  price: number;
};

const LOG_LABELS: Record<string, string> = {
  create: "мероприятие создано",
  update: "мероприятие изменено",
  generate: "наборы пересобраны",
  set_update: "набор изменён",
  set_add: "набор добавлен",
  set_delete: "набор удалён",
  submit: "отправлено на согласование",
  recall: "отозвано в черновик",
  approve: "утверждено",
  unapprove: "утверждение снято",
  boss_sent: "отправлено боссу в Telegram",
  boss_approved: "отмечено: согласовано",
  boss_rejected: "отмечено: не согласовано",
  boss_pending: "отмечено: ожидает согласования",
  boss_reset: "отметка согласования сброшена",
  ship: "отмечено: отгружено",
  unship: "отметка отгрузки снята",
  delete: "мероприятие удалено",
  restore: "мероприятие восстановлено",
};

export default function DraftPage() {
  const { id } = useParams<{ id: string }>();
  const eventId = Number(id);
  const navigate = useNavigate();
  const { isStaff, name: userName } = useAuth();

  const [event, setEvent] = useState<Event | null>(null);
  const [sets, setSets] = useState<GiftSet[]>([]);
  const [previousSets, setPreviousSets] = useState<GiftSet[] | null>(null);
  const [variant, setVariant] = useState(0);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  // Budget adjustment slider — shows absolute target, not increment
  const [targetBudget, setTargetBudget] = useState<number | null>(null);
  const [previousBudget, setPreviousBudget] = useState<number | null>(null);
  const [applyingBudget, setApplyingBudget] = useState(false);

  // Inline edit state: per-set dirty items (only set when user modifies)
  const [dirtyItems, setDirtyItems] = useState<Record<number, GiftItem[]>>({});
  const [savingId, setSavingId] = useState<number | null>(null);

  // Catalog for add-item search
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addSetId, setAddSetId] = useState<number | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [dropdownHighlight, setDropdownHighlight] = useState(-1);
  const addInputRef = useRef<HTMLInputElement>(null);

  // Add new set (custom events)
  const [newSetName, setNewSetName] = useState("");
  const [newSetCount, setNewSetCount] = useState(1);
  const [addingSet, setAddingSet] = useState(false);
  const [showNewSetInput, setShowNewSetInput] = useState(false);

  // Editing count on existing sets
  const [editingCountId, setEditingCountId] = useState<number | null>(null);
  const [editingCountVal, setEditingCountVal] = useState(1);

  // Boss approval popup
  const [showBossPopup, setShowBossPopup] = useState(false);
  const [bossComment, setBossComment] = useState("");
  const [sendingBoss, setSendingBoss] = useState(false);

  // Action history (staff only)
  const [log, setLog] = useState<EventLogEntry[]>([]);
  const [showLog, setShowLog] = useState(false);

  const saveSetCount = async (gs: GiftSet, newCount: number) => {
    if (!event) return;
    setEditingCountId(null);
    const count = Math.max(newCount, 1);
    const noms = [...(event.nominations_data ?? [])] as Nomination[];
    const idx = noms.findIndex((n) => n.name === gs.nomination_name);
    if (idx >= 0) noms[idx] = { ...noms[idx], place1: count };
    else noms.push({ name: gs.nomination_name, place1: count, place2: 1, place3: 1 });
    const updated = await api.events.update(eventId, {
      ...buildEventPayload(event),
      nominations: noms,
    } as Parameters<typeof api.events.update>[1]);
    setEvent(updated);
  };

  const load = async () => {
    const [ev, ss] = await Promise.all([api.events.get(eventId), api.events.sets(eventId)]);
    setEvent(ev);
    setSets(ss);
    if (ss.length > 0) setExpanded(new Set([ss[0].id]));
    setLoading(false);
  };

  useEffect(() => { load(); }, [eventId]);

  useEffect(() => {
    if (!isStaff || !event) return;
    api.events.log(eventId).then(setLog).catch(() => {});
  }, [eventId, isStaff, event?.status, event?.boss_approval_status, event?.gifts_sent, event?.shipped_date]);

  const addNewSet = async () => {
    if (!event) return;
    const name = newSetName.trim() || "Новый набор";
    const count = Math.max(newSetCount || 1, 1);
    setAddingSet(true);
    try {
      const gs = await api.events.addSet(eventId, name);
      // Persist count into nominations_data so getSetCount works
      if (count > 1) {
        const noms = [...(event.nominations_data ?? [])];
        const idx = noms.findIndex((n: { name: string }) => n.name === name);
        if (idx >= 0) noms[idx] = { ...noms[idx], place1: count };
        else noms.push({ name, place1: count, place2: 1, place3: 1 });
        const updated = await api.events.update(eventId, {
          ...event,
          nominations: noms,
        } as Parameters<typeof api.events.update>[1]);
        setEvent(updated);
      }
      setSets((prev) => [...prev, gs]);
      setExpanded((prev) => new Set([...prev, gs.id]));
      setNewSetName("");
      setNewSetCount(1);
      setShowNewSetInput(false);
    } finally {
      setAddingSet(false);
    }
  };

  const deleteSet = async (setId: number) => {
    await api.events.deleteSet(eventId, setId);
    setSets((prev) => prev.filter((s) => s.id !== setId));
  };

  // Preload catalog up front — the first gift set auto-expands on load,
  // bypassing toggleExpand() (which previously was the only trigger for this)
  useEffect(() => { loadCatalog(); }, []);

  const loadCatalog = async () => {
    if (catalogLoaded) return;
    const [pigments, consumables] = await Promise.all([
      api.catalog.pigments(),
      api.catalog.consumables(),
    ]);
    const entries: CatalogEntry[] = [
      ...pigments
        .filter((p: PigmentWithSettings) => !p.is_hidden && p.name)
        .map((p: PigmentWithSettings) => ({
          sku_id: p.id,
          sku_type: "pigment" as const,
          name: p.name!,
          line: p.line ?? undefined,
          zone: p.zone ?? undefined,
          price: p.price_ru ?? 0,
        })),
      ...consumables
        .filter((c: ConsumableWithSettings) => !c.is_hidden && c.name)
        .map((c: ConsumableWithSettings) => ({
          sku_id: c.id,
          sku_type: (c.category === "Сэмплы" ? "sample" : c.category === "Сертификаты" ? "certificate" : "consumable") as "consumable" | "sample" | "certificate",
          name: c.name!,
          category: c.category ?? undefined,
          price: c.price_ru ?? 0,
        })),
    ];
    setCatalog(entries);
    setCatalogLoaded(true);
  };

  const handleGenerate = async () => {
    const nextVariant = variant + 1;
    setGenerating(true);
    setDirtyItems({});
    try {
      const ss = await api.events.generate(eventId, nextVariant);
      setPreviousSets(sets.length > 0 ? sets : null);
      setSets(ss);
      setVariant(nextVariant);
      if (ss.length > 0) setExpanded(new Set([ss[0].id]));
    } finally {
      setGenerating(false);
    }
  };

  const buildEventPayload = (ev: Event, overrides: Partial<{ total_budget: number }> = {}) => {
    const nominations = ((ev.nominations_data ?? ev.nominations ?? []) as Nomination[]);
    return {
      name: ev.name,
      date: ev.date,
      country: ev.country,
      region: ev.region,
      warehouse: ev.warehouse,
      event_type: ev.event_type ?? "чемпионат",
      recipients: ev.recipients,
      mode: ev.mode,
      level: ev.level,
      grand_prix_count: ev.grand_prix_count ?? 0,
      has_trade_booth: ev.has_trade_booth ?? false,
      has_speaker_nonstop: ev.has_speaker_nonstop ?? false,
      has_speaker_stage: ev.has_speaker_stage ?? false,
      giveaways_count: ev.giveaways_count ?? 0,
      giveaway_mode: ((ev as unknown as { giveaway_mode?: string }).giveaway_mode ?? "одинаковые") as "одинаковые" | "разные",
      participants_count: ev.participants_count ?? 0,
      nominations,
      participants_budget: ev.participants_budget ?? 500,
      participants_use_certificate: ev.participants_use_certificate ?? false,
      total_budget: ev.total_budget,
      city: (ev as unknown as { city?: string | null }).city ?? null,
      ...overrides,
    };
  };

  const handleUndo = async () => {
    if (!previousSets) return;
    setSets(previousSets);
    setPreviousSets(null);
    setVariant((v) => Math.max(0, v - 1));
    if (previousSets.length > 0) setExpanded(new Set([previousSets[0].id]));
    // Restore previous budget in DB and state
    if (previousBudget !== null && event) {
      setEvent((e) => e ? { ...e, total_budget: previousBudget } : e);
      setPreviousBudget(null);
      await api.events.update(eventId, buildEventPayload(event, { total_budget: previousBudget }));
    }
    setTargetBudget(null);
  };

  const handleApprove = async () => {
    const updated = await api.events.approve(eventId);
    setEvent(updated);
  };

  const handleUnapprove = async () => {
    const updated = await api.events.unapprove(eventId);
    setEvent(updated);
  };

  const handleBossStatus = async (status: "approved_boss" | "rejected_boss" | null) => {
    if (status === "approved_boss" && !window.confirm("Отметить мероприятие как согласованное боссом?")) return;
    try {
      const updated = await api.events.setBossStatus(eventId, status);
      setEvent(updated);
    } catch {
      alert("Не удалось сохранить отметку. Попробуй ещё раз.");
    }
  };

  const handleSubmit = async () => {
    const updated = await api.events.submit(eventId);
    setEvent(updated);
  };

  const handleNotifyBoss = async () => {
    if (!event) return;
    setSendingBoss(true);
    try {
      await api.events.notifyBoss(eventId, {
        comment: bossComment.trim() || undefined,
        sent_by: userName || undefined,
      });
      setShowBossPopup(false);
      setBossComment("");
      const updated = await api.events.get(eventId);
      setEvent(updated);
    } catch {
      alert("Ошибка отправки. Проверь настройки Telegram.");
    } finally {
      setSendingBoss(false);
    }
  };

  const handleRecall = async () => {
    const updated = await api.events.recall(eventId);
    setEvent(updated);
  };

  const handleExport = async (format: "manager" | "organizer" = "manager") => {
    setExporting(true);
    try {
      const res = await fetch(api.events.exportUrl(eventId, format));
      if (!res.ok) throw new Error("Ошибка экспорта");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = format === "organizer"
        ? `FACE_Organizer_${eventId}.xlsx`
        : `FACE_Gift_${eventId}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      alert("Не удалось скачать файл. Убедитесь, что наборы сформированы.");
    } finally {
      setExporting(false);
    }
  };

  // How many real people does a GiftSet represent?
  const getSetCount = (gs: GiftSet): number => {
    if (!event) return 1;
    if (gs.place === "участник") return Math.max(event.participants_count || 1, 1);
    if (gs.place === "гран-при") return 1;
    if (gs.place === "розыгрыш") {
      const mode = (event as unknown as { giveaway_mode?: string }).giveaway_mode ?? "одинаковые";
      return mode === "разные" ? 1 : Math.max(event.giveaways_count || 1, 1);
    }
    const noms = (event.nominations_data ?? []) as Nomination[];
    const nom = noms.find((n) => n.name === gs.nomination_name);
    if (!nom) return 1;
    if (gs.place === "набор") return Math.max(nom.place1 || 1, 1);
    const key = `place${gs.place}` as "place1" | "place2" | "place3";
    return Math.max(nom[key] || 1, 1);
  };

  const totalGiftCount = sets.reduce((s, gs) => s + getSetCount(gs), 0);
  const totalCost = sets.reduce((s, gs) => s + gs.total_price * getSetCount(gs), 0);

  const handleApplyBudget = async () => {
    if (!event || targetBudget === null) return;
    setApplyingBudget(true);
    setDirtyItems({});
    try {
      setPreviousBudget(event.total_budget ?? null);
      await api.events.update(eventId, buildEventPayload(event, { total_budget: targetBudget }));
      setEvent((e) => e ? { ...e, total_budget: targetBudget } : e);
      const ss = await api.events.generate(eventId, variant + 1);
      setPreviousSets(sets.length > 0 ? sets : null);
      setSets(ss);
      setVariant((v) => v + 1);
      setTargetBudget(null);
      if (ss.length > 0) setExpanded(new Set([ss[0].id]));
    } finally {
      setApplyingBudget(false);
    }
  };

  // ── Inline editing helpers ──────────────────────────────────────────────────

  const isDirty = (setId: number) => setId in dirtyItems;

  const getItems = (gs: GiftSet): GiftItem[] =>
    isDirty(gs.id) ? dirtyItems[gs.id] : (gs.items || []);

  const removeItem = (gs: GiftSet, item: GiftItem) => {
    const current = getItems(gs);
    setDirtyItems((prev) => ({
      ...prev,
      [gs.id]: current.filter(
        (i) => !(i.sku_type === item.sku_type && i.sku_id === item.sku_id)
      ),
    }));
  };

  const cancelEdit = (gs: GiftSet) => {
    setDirtyItems((prev) => {
      const next = { ...prev };
      delete next[gs.id];
      return next;
    });
    if (addSetId === gs.id) {
      setAddSetId(null);
      setAddQuery("");
      setShowDropdown(false);
    }
  };

  const saveEdit = async (gs: GiftSet) => {
    const items = dirtyItems[gs.id];
    if (!items) return;
    setSavingId(gs.id);
    try {
      const updated = await api.events.updateSet(eventId, gs.id, items);
      setSets((prev) => prev.map((s) => (s.id === gs.id ? updated : s)));
      cancelEdit(gs);
    } finally {
      setSavingId(null);
    }
  };

  const addItem = (gs: GiftSet, entry: CatalogEntry) => {
    const current = getItems(gs);
    if (current.some((i) => i.sku_type === entry.sku_type && i.sku_id === entry.sku_id)) return;
    const newItem: GiftItem = {
      sku_type: entry.sku_type,
      sku_id: entry.sku_id,
      name: entry.name,
      line: entry.line,
      zone: entry.zone,
      category: entry.category,
      qty: 1,
      price: entry.price,
    };
    setDirtyItems((prev) => ({
      ...prev,
      [gs.id]: [...current, newItem],
    }));
    setAddQuery("");
    setShowDropdown(false);
    addInputRef.current?.focus();
  };

  const toggleExpand = (setId: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(setId)) next.delete(setId);
      else next.add(setId);
      return next;
    });
    loadCatalog(); // preload catalog silently when any set is opened
  };

  // Sort items: samples first → pigments (grouped by line, lines alpha) → consumables (alpha)
  const sortItems = (items: GiftItem[]): GiftItem[] => {
    const typeOrder: Record<string, number> = { sample: 0, pigment: 1, consumable: 2, certificate: 3 };
    return [...items].sort((a, b) => {
      const tA = typeOrder[a.sku_type] ?? 9;
      const tB = typeOrder[b.sku_type] ?? 9;
      if (tA !== tB) return tA - tB;
      const lineA = (a.line ?? "").toLowerCase();
      const lineB = (b.line ?? "").toLowerCase();
      if (lineA !== lineB) return lineA.localeCompare(lineB, "ru");
      return (a.name ?? "").localeCompare(b.name ?? "", "ru");
    });
  };

  const filteredCatalog = useMemo(() => {
    const q = addQuery.trim();
    if (q.length < 1) return [];
    const tokens = q.split(/\s+/);
    return catalog
      .filter((c) => _catalogMatch(c.name, tokens) || _catalogMatch(c.line ?? "", tokens))
      .slice(0, 15);
  }, [addQuery, catalog]);

  if (loading) return <div className="text-center py-20 text-luxe-grey-mid text-sm tracking-widest uppercase">Загрузка...</div>;
  if (!event) return <div className="text-center py-20 text-black/40">Мероприятие не найдено</div>;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col gap-4 mb-6">
        <div>
          <Link to="/" className="text-xs tracking-widest uppercase text-luxe-grey-mid hover:text-black/60 mb-2 inline-block transition-colors">
            ← Все мероприятия
          </Link>
          <h1 className="text-3xl font-black tracking-tight text-luxe-black uppercase">{event.name}</h1>
          <div className="flex flex-wrap gap-3 mt-2 text-xs text-black/40 font-light">
            <span>{event.date}</span>
            <span>{event.region}</span>
            <span>{event.warehouse}</span>
            <span className={`badge ${
              event.status === "draft"    ? "bg-black/10 text-black/50"
              : event.status === "approved" ? "bg-luxe-black text-white"
              : "bg-luxe-silver text-black/70"
            }`}>
              {event.status === "draft" ? "Черновик"
                : event.status === "approved" ? "Утверждён"
                : "Наборы подобраны"}
            </span>
          </div>
        </div>

        <div className="flex gap-2 flex-wrap items-center">
          {previousSets && (
            <button
              className="btn-secondary text-sm"
              onClick={handleUndo}
              title="Вернуться к предыдущей версии наборов"
            >
              Отменить
            </button>
          )}
          <button
            className="btn-secondary text-sm"
            onClick={() => navigate(`/events/${eventId}/edit`)}
          >
            Редактировать
          </button>
          {event.event_type === "чемпионат" && (
            <button
              className="btn-secondary text-sm"
              onClick={handleGenerate}
              disabled={generating}
            >
              {generating ? "Подбираем..." : "Другой вариант"}
            </button>
          )}

          {/* Export buttons */}
          {sets.length > 0 && (
            <>
              <button
                className="btn-secondary text-sm"
                onClick={() => handleExport("manager")}
                disabled={exporting}
                title="Сводный список позиций для склада (с ценами)"
              >
                {exporting ? "..." : "Экспорт: склад"}
              </button>
              <button
                className="btn-secondary text-sm"
                onClick={() => handleExport("organizer")}
                disabled={exporting}
                title="Таблица наборов для организатора (без цен)"
              >
                {exporting ? "..." : "Экспорт: организатор"}
              </button>
            </>
          )}

          {/* Status-progress group — pushed to the right */}
          <div className="flex gap-2 ml-auto">
            {/* Submit for internal approval — only on draft */}
            {event.status === "draft" && sets.length > 0 && (
              <button className="btn-primary text-sm" onClick={handleSubmit}>
                Согласование
              </button>
            )}

            {/* Boss approval — always visible when sets exist, independent of internal status */}
            {sets.length > 0 && (
              <button
                onClick={() => setShowBossPopup(true)}
                title="Отправить список подарков боссу в Telegram для финального подтверждения"
                className="text-sm px-4 py-2 rounded-xl font-medium text-white transition-all"
                style={{
                  background: event.boss_approval_status === "pending_boss"
                    ? "rgba(180,140,0,0.7)"
                    : event.boss_approval_status === "approved_boss"
                    ? "rgba(0,140,60,0.7)"
                    : event.boss_approval_status === "rejected_boss"
                    ? "rgba(170,40,40,0.7)"
                    : "rgba(30,30,30,0.45)",
                  backdropFilter: "blur(12px)",
                  WebkitBackdropFilter: "blur(12px)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.08)",
                }}
              >
                {event.boss_approval_status === "pending_boss"
                  ? "⏳ Ожидает БОСС"
                  : event.boss_approval_status === "approved_boss"
                  ? "✅ Согласовано БОСС"
                  : event.boss_approval_status === "rejected_boss"
                  ? "❌ Не согласовано БОСС"
                  : "Согласование БОСС"}
              </button>
            )}

            {/* Manual boss decision — for answers given outside the Telegram buttons */}
            {isStaff && sets.length > 0 && (
              <div className="flex items-center gap-1 text-xs text-black/50">
                <span className="hidden sm:inline">Отметить:</span>
                <button
                  className="btn-secondary text-xs py-1.5 px-3"
                  onClick={() => handleBossStatus("approved_boss")}
                  disabled={event.boss_approval_status === "approved_boss"}
                  title="Босс согласовал (например, в личных сообщениях)"
                >
                  Согласовано
                </button>
                <button
                  className="btn-secondary text-xs py-1.5 px-3"
                  onClick={() => handleBossStatus("rejected_boss")}
                  disabled={event.boss_approval_status === "rejected_boss"}
                  title="Босс не согласовал"
                >
                  Не согласовано
                </button>
                {event.boss_approval_status && (
                  <button
                    className="text-xs text-black/30 hover:text-black/60 transition-colors px-1"
                    onClick={() => handleBossStatus(null)}
                    title="Сбросить отметку согласования"
                  >
                    Сбросить
                  </button>
                )}
              </div>
            )}

            {/* Recall to draft — when still pending */}
            {event.status === "pending" && (
              <button
                className="btn-secondary text-sm text-black/50"
                onClick={handleRecall}
                title="Вернуть в черновик для доработки"
              >
                Отозвать
              </button>
            )}

            {/* Approve — stays visible once approved, just disabled + highlighted */}
            {isStaff && sets.length > 0 && (event.status === "pending" || event.status === "approved") && (
              <button
                className={`btn-primary text-sm flex items-center gap-1.5 ${
                  event.status === "approved" ? "pointer-events-none" : ""
                }`}
                onClick={event.status === "pending" ? handleApprove : undefined}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                {event.status === "approved" ? "Утверждено" : "Утвердить"}
              </button>
            )}

            {/* Revert approval — small, separate from the highlighted state above */}
            {isStaff && event.status === "approved" && (
              <button
                className="text-xs text-black/30 hover:text-black/60 transition-colors px-1"
                onClick={handleUnapprove}
                title="Снять утверждение"
              >
                Снять
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Summary */}
      {sets.length > 0 && (
        <div className={`grid grid-cols-1 gap-4 mb-6 ${event.event_type === "чемпионат" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          <div className="card text-center">
            <div className="text-2xl font-black text-luxe-black">{totalGiftCount}</div>
            <div className="text-xs text-black/40 mt-0.5">подарков итого</div>
            {sets.length !== totalGiftCount && (
              <div className="text-xs text-black/30">{sets.length} видов наборов</div>
            )}
          </div>
          {event.event_type === "чемпионат" && (() => {
            const planned = event.total_budget && event.total_budget > 0 ? event.total_budget : totalCost;
            const sliderVal = targetBudget ?? planned;
            const sliderMin = Math.max(5000, Math.round(planned * 0.3 / 1000) * 1000);
            const sliderMax = Math.max(Math.round(planned * 2.5 / 10000) * 10000, 150000);
            const diff = sliderVal - planned;
            const changed = targetBudget !== null && Math.abs(diff) >= 1000;
            return (
              <div className="card col-span-1 flex flex-col gap-2">
                <div className="text-xs text-black/40 font-medium">Бюджет на подарки</div>
                <input
                  type="range"
                  min={sliderMin}
                  max={sliderMax}
                  step={1000}
                  value={sliderVal}
                  onChange={(e) => setTargetBudget(Number(e.target.value))}
                  className="w-full accent-black"
                />
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xl font-black tabular-nums text-luxe-black">
                      {sliderVal.toLocaleString("ru-RU")} ₽
                    </span>
                    {changed && (
                      <span className={`ml-2 text-xs font-medium tabular-nums ${diff > 0 ? "text-black/50" : "text-black/40"}`}>
                        {diff > 0 ? `+${diff.toLocaleString("ru-RU")}` : diff.toLocaleString("ru-RU")} ₽
                      </span>
                    )}
                  </div>
                  {changed && (
                    <button
                      className="btn-primary text-xs py-1 px-3 shrink-0"
                      onClick={handleApplyBudget}
                      disabled={applyingBudget}
                    >
                      {applyingBudget ? "..." : "Пересобрать"}
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
          <div className="card text-center">
            <div className="text-2xl font-black text-luxe-black">
              {totalCost.toLocaleString("ru-RU")} ₽
            </div>
            <div className="text-xs text-black/40 mt-0.5">итого по мероприятию</div>
            {event.event_type === "чемпионат" && event.total_budget && event.total_budget > 0 && (
              <div className={`text-xs mt-1 font-medium ${
                totalCost > event.total_budget * 1.05
                  ? "text-black/60"
                  : "text-black/30"
              }`}>
                запланировано {event.total_budget.toLocaleString("ru-RU")} ₽
                {totalCost > event.total_budget * 1.05 && " !"}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sets */}
      {sets.length === 0 ? (
        <div className="card text-center py-12">
          {event.event_type === "чемпионат" ? (
            <>
              <p className="text-black/40 mb-4">Черновик ещё не сформирован</p>
              <button className="btn-primary" onClick={handleGenerate}>
                Сформировать набор
              </button>
            </>
          ) : (
            <>
              <p className="text-black/40 mb-4">Наборов пока нет — добавь первый</p>
              {showNewSetInput ? (
                <div className="flex flex-wrap items-center gap-3 max-w-lg mx-auto">
                  <input
                    autoFocus
                    className="input flex-1 min-w-40"
                    placeholder="Название набора"
                    value={newSetName}
                    onChange={(e) => setNewSetName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") addNewSet(); if (e.key === "Escape") { setShowNewSetInput(false); setNewSetName(""); setNewSetCount(1); } }}
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs text-black/40 whitespace-nowrap">× кол-во:</span>
                    <input
                      type="number"
                      min={1}
                      className="input text-sm w-16 py-1.5 px-2 text-center"
                      value={newSetCount}
                      onChange={(e) => setNewSetCount(Math.max(1, parseInt(e.target.value) || 1))}
                    />
                  </div>
                  <button className="btn-primary text-sm px-4 shrink-0" onClick={addNewSet} disabled={addingSet}>{addingSet ? "..." : "Добавить"}</button>
                  <button className="btn-secondary text-sm px-3 shrink-0" onClick={() => { setShowNewSetInput(false); setNewSetName(""); setNewSetCount(1); }}>Отмена</button>
                </div>
              ) : (
                <button className="btn-primary" onClick={() => setShowNewSetInput(true)}>
                  + Добавить набор
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {sets.map((gs) => {
            const dirty = isDirty(gs.id);
            const currentItems = getItems(gs);
            const displayItems = sortItems(currentItems);
            const displayTotal = currentItems.reduce((s, i) => s + i.price * i.qty, 0);
            const isAddingToThis = addSetId === gs.id;
            const dropdownOpenHere = showDropdown && isAddingToThis;

            return (
              // backdrop-filter on .card creates its own stacking context, so a plain
              // z-index on the dropdown can't escape above the next sibling card —
              // raise the whole card's stacking order while its dropdown is open
              <div key={gs.id} className={`card p-0 overflow-visible ${dirty ? "ring-2 ring-black/15" : ""} ${dropdownOpenHere ? "relative z-20" : ""}`}>
                {/* Row header */}
                <div className="w-full flex items-center justify-between px-5 py-3 hover:bg-black/5 transition-colors rounded-2xl">
                  <button
                    className="flex items-center gap-3 flex-1 text-left"
                    onClick={() => toggleExpand(gs.id)}
                  >
                    <span className="font-semibold text-luxe-black">{gs.nomination_name}</span>
                    {event.event_type === "чемпионат" && (
                      <span className="text-sm text-black/40">{PLACE_LABELS[gs.place] ?? gs.place}</span>
                    )}
                  </button>

                  <div className="flex items-center gap-3">
                    {event.event_type !== "чемпионат" && (
                      editingCountId === gs.id ? (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <span className="text-xs text-black/40">× кол-во:</span>
                          <input
                            autoFocus
                            type="number"
                            min={1}
                            className="input text-sm w-14 py-0.5 px-2 text-center"
                            value={editingCountVal}
                            onChange={(e) => setEditingCountVal(Math.max(1, parseInt(e.target.value) || 1))}
                            onBlur={() => saveSetCount(gs, editingCountVal)}
                            onKeyDown={(e) => { if (e.key === "Enter") saveSetCount(gs, editingCountVal); if (e.key === "Escape") setEditingCountId(null); }}
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          title="Изменить количество"
                          onClick={(e) => { e.stopPropagation(); setEditingCountId(gs.id); setEditingCountVal(getSetCount(gs)); }}
                          className="text-xs text-black/40 bg-black/10 hover:bg-black/15 px-2 py-0.5 rounded-full transition-colors"
                        >
                          × {getSetCount(gs)} чел.
                        </button>
                      )
                    )}
                    {event.event_type === "чемпионат" && getSetCount(gs) > 1 && (
                      <span className="text-xs text-black/40 bg-black/10 px-2 py-0.5 rounded-full">
                        × {getSetCount(gs)} чел.
                      </span>
                    )}
                    <span className="text-sm font-semibold text-black/60">
                      {displayTotal.toLocaleString("ru-RU")} ₽
                    </span>

                    {dirty && (
                      <div className="flex gap-1.5">
                        <button
                          className="btn-primary text-xs px-3 py-1"
                          onClick={(e) => { e.stopPropagation(); saveEdit(gs); }}
                          disabled={savingId === gs.id}
                        >
                          {savingId === gs.id ? "..." : "Сохранить"}
                        </button>
                        <button
                          className="btn-secondary text-xs px-3 py-1"
                          onClick={(e) => { e.stopPropagation(); cancelEdit(gs); }}
                          disabled={savingId === gs.id}
                        >
                          Отменить
                        </button>
                      </div>
                    )}

                    {event.event_type !== "чемпионат" && !dirty && (
                      <button
                        className="text-black/20 hover:text-red-400 text-sm transition-colors"
                        title="Удалить набор"
                        onClick={(e) => { e.stopPropagation(); if (confirm(`Удалить набор «${gs.nomination_name}»?`)) deleteSet(gs.id); }}
                      >×</button>
                    )}
                    <button
                      className="text-black/30 text-sm w-4"
                      onClick={() => toggleExpand(gs.id)}
                    >
                      {expanded.has(gs.id) ? "▲" : "▼"}
                    </button>
                  </div>
                </div>

                {/* Expanded content */}
                {expanded.has(gs.id) && (
                  <div className="border-t border-black/5 px-3 sm:px-5 py-3">
                    <div className="overflow-x-auto -mx-1">
                    <table className="w-full text-sm min-w-[420px]">
                      <thead>
                        <tr className="text-xs text-black/30 border-b border-black/5">
                          <th className="text-left pb-2 font-medium w-8">#</th>
                          <th className="text-left pb-2 font-medium">Наименование</th>
                          <th className="text-left pb-2 font-medium">Тип</th>
                          <th className="text-center pb-2 font-medium w-12">Кол</th>
                          <th className="text-right pb-2 font-medium w-24">Цена</th>
                          <th className="w-6" />
                        </tr>
                      </thead>
                      <tbody>
                        {displayItems.map((item, idx) => (
                          <tr key={`${item.sku_type}-${item.sku_id}-${idx}`} className="border-b border-black/5 hover:bg-black/5 group">
                            <td className="py-1.5 text-black/30 text-xs">{idx + 1}</td>
                            <td className="py-1.5 font-medium text-luxe-black">
                              {item.name}
                              {item.line && (
                                <span className="ml-1.5 text-xs text-black/30 font-normal">({item.line})</span>
                              )}
                            </td>
                            <td className="py-1.5">
                              <span className={`badge text-xs ${SKU_BADGE[item.sku_type] ?? "bg-black/10 text-black/50"}`}>
                                {SKU_LABEL[item.sku_type] ?? item.sku_type}
                              </span>
                            </td>
                            <td className="py-1.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  className="w-5 h-5 rounded text-black/40 hover:text-black hover:bg-black/8 text-sm leading-none transition-all"
                                  onClick={() => {
                                    const newQty = Math.max(1, item.qty - 1);
                                    const updated = (dirtyItems[gs.id] ?? gs.items).map((i: GiftItem) =>
                                      i.sku_type === item.sku_type && i.sku_id === item.sku_id ? { ...i, qty: newQty } : i
                                    );
                                    setDirtyItems((d) => ({ ...d, [gs.id]: updated }));
                                  }}
                                >−</button>
                                <span className="w-5 text-black/60 text-sm">{item.qty}</span>
                                <button
                                  className="w-5 h-5 rounded text-black/40 hover:text-black hover:bg-black/8 text-sm leading-none transition-all"
                                  onClick={() => {
                                    const newQty = item.qty + 1;
                                    const updated = (dirtyItems[gs.id] ?? gs.items).map((i: GiftItem) =>
                                      i.sku_type === item.sku_type && i.sku_id === item.sku_id ? { ...i, qty: newQty } : i
                                    );
                                    setDirtyItems((d) => ({ ...d, [gs.id]: updated }));
                                  }}
                                >+</button>
                              </div>
                            </td>
                            <td className="py-1.5 text-right text-black/60">
                              {item.sku_type === "certificate" ? (
                                <input
                                  type="number"
                                  min={0}
                                  className="input text-sm w-24 py-0.5 text-right"
                                  value={item.price || ""}
                                  placeholder="0 ₽"
                                  onChange={(e) => {
                                    const newPrice = parseInt(e.target.value) || 0;
                                    const updated = (dirtyItems[gs.id] ?? gs.items).map((i: GiftItem) =>
                                      i.sku_type === item.sku_type && i.sku_id === item.sku_id ? { ...i, price: newPrice } : i
                                    );
                                    setDirtyItems((d) => ({ ...d, [gs.id]: updated }));
                                  }}
                                />
                              ) : (
                              <>{item.price.toLocaleString("ru-RU")} ₽</>
                              )}
                            </td>
                            <td className="py-1.5 pl-1">
                              <button
                                className="opacity-0 group-hover:opacity-100 text-black/25 hover:text-red-500 transition-all text-lg leading-none w-5 text-center"
                                onClick={() => removeItem(gs, item)}
                                title="Удалить позицию"
                              >
                                ×
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>

                    {/* Add item (compact) + totals — single row */}
                    <div className="mt-3 flex items-center gap-3">
                      <div className="relative w-56 shrink-0">
                        <input
                          ref={isAddingToThis ? addInputRef : undefined}
                          type="text"
                          className="input text-sm w-full py-1.5"
                          placeholder="Добавить позицию..."
                          value={isAddingToThis ? addQuery : ""}
                          onChange={(e) => {
                            setAddSetId(gs.id);
                            setAddQuery(e.target.value);
                            setShowDropdown(true);
                            setDropdownHighlight(-1);
                          }}
                          onFocus={() => {
                            setAddSetId(gs.id);
                            if (addQuery.trim()) setShowDropdown(true);
                          }}
                          onBlur={() => setTimeout(() => { setShowDropdown(false); setDropdownHighlight(-1); }, 150)}
                          onKeyDown={(e) => {
                            if (!showDropdown || !isAddingToThis) return;
                            const available = filteredCatalog.filter(en => !currentItems.some(i => i.sku_type === en.sku_type && i.sku_id === en.sku_id));
                            if (e.key === "ArrowDown") {
                              e.preventDefault();
                              setDropdownHighlight(h => Math.min(h + 1, available.length - 1));
                            } else if (e.key === "ArrowUp") {
                              e.preventDefault();
                              setDropdownHighlight(h => Math.max(h - 1, 0));
                            } else if (e.key === "Enter") {
                              e.preventDefault();
                              const target = dropdownHighlight >= 0 ? available[dropdownHighlight] : (available.length === 1 ? available[0] : null);
                              if (target) { addItem(gs, target); setDropdownHighlight(-1); }
                            } else if (e.key === "Escape") {
                              setShowDropdown(false); setDropdownHighlight(-1);
                            }
                          }}
                        />
                        {showDropdown && isAddingToThis && filteredCatalog.length > 0 && (
                          <div className="absolute z-50 left-0 w-[26rem] top-full mt-1 bg-white/95 backdrop-blur border border-black/10 rounded-xl shadow-lg max-h-60 overflow-y-auto">
                          {filteredCatalog.map((entry, idx) => {
                            const already = currentItems.some(
                              (i) => i.sku_type === entry.sku_type && i.sku_id === entry.sku_id
                            );
                            const availIdx = filteredCatalog.filter((_, j) => j < idx && !currentItems.some(i => i.sku_type === filteredCatalog[j].sku_type && i.sku_id === filteredCatalog[j].sku_id)).length;
                            const highlighted = !already && dropdownHighlight === availIdx;
                            return (
                              <button
                                key={`${entry.sku_type}-${entry.sku_id}`}
                                className={`w-full flex items-start justify-between gap-3 px-4 py-2.5 text-sm text-left transition-colors border-l-2 ${already ? "opacity-40 cursor-not-allowed border-transparent" : highlighted ? "bg-black/10 border-luxe-black" : "hover:bg-black/5 border-transparent"}`}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => !already && addItem(gs, entry)}
                              >
                                <span className="flex items-start gap-3 min-w-0">
                                  <span className={`badge text-xs shrink-0 whitespace-nowrap w-24 justify-center ${SKU_BADGE[entry.sku_type] ?? "bg-black/10 text-black/50"}`}>
                                    {SKU_LABEL[entry.sku_type]}
                                  </span>
                                  <span className="min-w-0">
                                    <span className="font-medium text-luxe-black">{entry.name}</span>
                                    {entry.line && <span className="text-black/30 text-xs ml-1">({entry.line})</span>}
                                  </span>
                                </span>
                                <span className="text-black/40 shrink-0 whitespace-nowrap">
                                  {entry.price.toLocaleString("ru-RU")} ₽
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                        {showDropdown && isAddingToThis && addQuery.trim().length >= 1 && filteredCatalog.length === 0 && (
                          <div className="absolute z-50 left-0 w-[26rem] top-full mt-1 bg-white/95 backdrop-blur border border-black/10 rounded-xl shadow-lg px-4 py-3 text-sm text-black/40">
                            Ничего не найдено
                          </div>
                        )}
                      </div>

                      {getSetCount(gs) > 1 && (
                        <div className="text-sm text-black/50 ml-auto whitespace-nowrap text-right">
                          <span className="text-xs">× {getSetCount(gs)} = </span>
                          <span className="font-black text-luxe-black">{(displayTotal * getSetCount(gs)).toLocaleString("ru-RU")} ₽</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Add set button — custom events only */}
          {event.event_type !== "чемпионат" && (
            <div className="mt-3">
              {showNewSetInput ? (
                <div className="card flex items-center gap-3 py-3 flex-wrap">
                  <input
                    autoFocus
                    className="input flex-1 min-w-40"
                    placeholder="Название набора"
                    value={newSetName}
                    onChange={(e) => setNewSetName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") addNewSet(); if (e.key === "Escape") { setShowNewSetInput(false); setNewSetName(""); setNewSetCount(1); } }}
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs text-black/40 whitespace-nowrap">× кол-во:</span>
                    <input
                      type="number"
                      min={1}
                      className="input text-sm w-16 py-1.5 px-2 text-center"
                      value={newSetCount}
                      onChange={(e) => setNewSetCount(Math.max(1, parseInt(e.target.value) || 1))}
                    />
                  </div>
                  <button className="btn-primary text-sm px-4 shrink-0" onClick={addNewSet} disabled={addingSet}>
                    {addingSet ? "..." : "Добавить"}
                  </button>
                  <button className="btn-secondary text-sm px-3 shrink-0" onClick={() => { setShowNewSetInput(false); setNewSetName(""); setNewSetCount(1); }}>
                    Отмена
                  </button>
                </div>
              ) : (
                <button
                  className="w-full py-3 rounded-2xl border-2 border-dashed border-black/15 text-sm text-black/40 hover:border-black/30 hover:text-black/60 transition-all"
                  onClick={() => setShowNewSetInput(true)}
                >
                  + Добавить набор
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Action history */}
      {isStaff && (
        <div className="mt-8">
          <button
            className="text-xs text-black/40 hover:text-black/70 transition-colors"
            onClick={() => setShowLog((v) => !v)}
          >
            {showLog ? "▾" : "▸"} История действий{log.length > 0 ? ` (${log.length})` : ""}
          </button>
          {showLog && (
            <div className="card mt-2 divide-y divide-black/5">
              {log.length === 0 ? (
                <div className="text-xs text-black/30 py-1">Пока пусто</div>
              ) : (
                log.map((l) => (
                  <div key={l.id} className="flex items-baseline justify-between gap-3 py-1.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-luxe-black">{l.actor}</span>
                      {l.actor_role === "manager" && <span className="text-black/30"> · менеджер</span>}
                      {l.actor_role === "telegram" && <span className="text-black/30"> · Telegram</span>}
                      <span className="text-black/60"> — {LOG_LABELS[l.action] ?? l.action}</span>
                      {l.details && <span className="text-black/30"> ({l.details})</span>}
                    </div>
                    <div className="text-black/30 tabular-nums shrink-0">
                      {l.created_at
                        ? new Date(l.created_at).toLocaleString("ru-RU", {
                            day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
                          })
                        : ""}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Boss approval popup */}
      {showBossPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.4)", backdropFilter: "blur(4px)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowBossPopup(false); }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <h2 className="text-lg font-semibold">Отправить на согласование боссу</h2>
            <p className="text-sm text-black/50">
              Убедись, что всё готово. В групповой чат упадёт Excel-файл с деталями заказа и кнопками для согласования.
            </p>
            <div>
              <label className="label">Комментарий (необязательно)</label>
              <textarea
                className="input resize-none"
                rows={3}
                placeholder="Срочность, особые договорённости, примечания..."
                value={bossComment}
                onChange={(e) => setBossComment(e.target.value)}
              />
            </div>
            <div className="flex gap-3 justify-end pt-2">
              <button
                className="btn-secondary text-sm"
                onClick={() => { setShowBossPopup(false); setBossComment(""); }}
                disabled={sendingBoss}
              >
                Отмена
              </button>
              <button
                className="btn-primary text-sm"
                onClick={handleNotifyBoss}
                disabled={sendingBoss}
              >
                {sendingBoss ? "Отправляю..." : "Отправить ✈️"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
