export interface Nomination {
  name: string;
  place1: number;
  place2: number;
  place3: number;
  is_custom?: boolean;
}

export type EventType = "чемпионат" | "мастер-класс" | "блоггерская рассылка" | "партнёрский ивент" | "собственное мероприятие FACE" | "другое";

export interface EventCreate {
  name: string;
  date: string;
  country: string;
  region: string;
  warehouse: "Россия" | "Европа";
  event_type: EventType;
  recipients: string;
  mode: "по номинациям" | "универсальный";
  level: "Скромный" | "Нормальный" | "Хороший";
  grand_prix_count: number;
  has_trade_booth: boolean;
  has_speaker_nonstop: boolean;
  has_speaker_stage: boolean;
  giveaways_count: number;
  giveaway_mode: "одинаковые" | "разные";
  participants_count: number;
  nominations: Nomination[];
  total_budget?: number;
  participants_budget: number;
  participants_use_certificate: boolean;
  created_by?: string | null;
  comment?: string | null;
  training_format?: string | null;
  city?: string | null;
}

export interface Event extends EventCreate {
  id: number;
  event_type: EventType;
  status: "draft" | "pending" | "approved";
  gifts_sent: boolean;
  shipped_date: string | null;
  created_at: string;
  nominations_data: Nomination[] | null;
  deleted_at: string | null;
  delete_reason: string | null;
  created_by?: string | null;
  comment?: string | null;
  training_format?: string | null;
  agreed_by?: string | null;
  boss_approval_status?: "pending_boss" | "approved_boss" | "rejected_boss" | null;
  boss_approval_comment?: string | null;
}

export type DeleteReason = "ошибка" | "отказ" | "напрямую";

export interface MonthlyBudget {
  id: number;
  month: string;   // "2025-06"
  planned: number; // ₽
}

export interface DashboardMonthStat {
  month: string;
  planned: number;
  actual_cost: number;
  events_count: number;
  shipped_count: number;
  top_items: { name: string; sku_type: string; qty: number }[];
}

export interface DashboardGeo {
  region: string;
  events_count: number;
  total_cost: number;
  countries: string[];
}

export interface ShippingDeadline {
  id: number;
  name: string;
  date: string;
  ship_by: string;
  days_until_ship: number;
  region: string;
  country: string;
  level: string;
}

export interface DashboardStats {
  monthly_stats: DashboardMonthStat[];
  geography: DashboardGeo[];
  upcoming_deadlines: ShippingDeadline[];
}

export type ProposalPerk =
  | "speaker_stage"
  | "speaker_nonstop"
  | "stand"
  | "logo"
  | "smm"
  | "certificate";

export interface ProposalCreate {
  name: string;
  date_text?: string | null;
  city?: string | null;
  social_link?: string | null;
  organizer_name?: string | null;
  organizer_contact?: string | null;
  expected_min?: number | null;
  expected_max?: number | null;
  perks?: ProposalPerk[] | null;
  requirements?: string | null;
  raw_text?: string | null;
}

export interface ProposalMessage {
  id: number;
  proposal_id: number;
  author_label: string;
  text: string;
  created_at: string;
}

export interface Proposal extends ProposalCreate {
  id: number;
  status: "new" | "chat" | "approved" | "rejected";
  decision_comment?: string | null;
  decided_at?: string | null;
  decided_by?: string | null;
  created_at: string;
  messages_count: number;
}

export interface GiftItem {
  sku_type: "pigment" | "consumable" | "sample" | "certificate";
  sku_id: number;
  name: string;
  line?: string;
  zone?: string;
  category?: string;
  qty: number;
  price: number;
}

export interface GiftSet {
  id: number;
  event_id: number;
  nomination_name: string;
  place: string;
  level: string;
  items: GiftItem[];
  total_price: number;
}

export interface CalcLevels {
  Скромный: number;
  Нормальный: number;
  Хороший: number;
}

export interface EventLogEntry {
  id: number;
  action: string;
  actor: string;
  actor_role: string | null;
  verified: boolean;
  details: string | null;
  created_at: string | null;
}
