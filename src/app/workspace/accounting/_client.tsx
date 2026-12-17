"use client";

import { Fragment, useState, useEffect, useRef } from "react";
import {
  collection, query, orderBy, onSnapshot,
  doc, updateDoc, deleteDoc, setDoc, getDoc,
  serverTimestamp,
} from "firebase/firestore";
import { ref as sRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { db, storage } from "@/lib/firebase";
import { useLightbox, Lightbox } from "@/app/_components/ImageLightbox";

type EntryType = "입금" | "출금";
type PaymentMethod = "카드" | "계좌이체" | "현금";

interface Attachment {
  name: string;
  url: string;
  fileType: "image" | "file";
}

interface AccountingEntry {
  id: string;
  date: string;
  type: EntryType;
  projectId: string;
  counterparty: string;
  category: string;
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  taxInvoice: boolean;
  attachments: Attachment[];
  note: string;
}

interface Project {
  id: string;
  name: string;
  clientName: string;
}

interface AccountingSettings {
  counterparties: string[];
  categories: string[];
}

interface FormState {
  date: string;
  type: EntryType;
  projectId: string;
  counterparty: string;
  category: string;
  description: string;
  amount: string;
  paymentMethod: PaymentMethod;
  taxInvoice: boolean;
  note: string;
  existingAttachments: Attachment[];
}

const today = new Date().toISOString().split("T")[0];
const currentMonth = today.slice(0, 7);

function emptyForm(): FormState {
  return {
    date: today,
    type: "출금",
    projectId: "",
    counterparty: "",
    category: "",
    description: "",
    amount: "",
    paymentMethod: "카드",
    taxInvoice: false,
    note: "",
    existingAttachments: [],
  };
}

function fmtAmount(n: number) {
  return n.toLocaleString("ko-KR") + "원";
}

// ─── TagSelect ───────────────────────────────────────────────────────────────
function TagSelect({
  options, value, onChange, onAddNew, newVal, setNewVal,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  onAddNew: (v: string) => Promise<void>;
  newVal: string;
  setNewVal: (v: string) => void;
}) {
  async function handleAdd() {
    const v = newVal.trim();
    if (!v) return;
    await onAddNew(v);
    onChange(v);
    setNewVal("");
  }

  return (
    <div className="flex flex-wrap gap-1.5 items-center">
      {options.map(opt => (
        <button
          key={opt}
          type="button"
          onClick={() => onChange(value === opt ? "" : opt)}
          className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
            value === opt ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
          }`}
        >
          {opt}
        </button>
      ))}
      <div className="flex items-center gap-1">
        <input
          value={newVal}
          onChange={e => setNewVal(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); handleAdd(); } }}
          placeholder="직접 입력"
          className="text-xs px-2 py-1 border border-gray-200 rounded-lg focus:outline-none focus:border-gray-500 text-gray-700 w-20"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!newVal.trim()}
          className="px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 rounded-lg text-gray-600 disabled:opacity-30 transition-colors font-medium"
        >+</button>
      </div>
    </div>
  );
}

// ─── ToggleGroup ─────────────────────────────────────────────────────────────
function ToggleGroup<T extends string>({
  options, value, onChange, colors,
}: {
  options: T[];
  value: T;
  onChange: (v: T) => void;
  colors?: Record<string, string>;
}) {
  return (
    <div className="flex gap-1.5">
      {options.map(opt => {
        const active = value === opt;
        const colorClass = active && colors?.[opt] ? colors[opt] : active ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200";
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${colorClass}`}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

// ─── FormRow ─────────────────────────────────────────────────────────────────
function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <label className="block text-xs font-medium text-gray-500 mb-1.5">{label}</label>
      {children}
    </div>
  );
}

// ─── AttachmentZone ───────────────────────────────────────────────────────────
function AttachmentZone({
  existingAttachments, pendingFiles, fileInputRef,
  onRemoveExisting, onRemovePending, onFileSelect,
}: {
  existingAttachments: Attachment[];
  pendingFiles: File[];
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onRemoveExisting: (i: number) => void;
  onRemovePending: (i: number) => void;
  onFileSelect: (files: FileList) => void;
}) {
  return (
    <div className="space-y-2">
      {(existingAttachments.length > 0 || pendingFiles.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {existingAttachments.map((att, i) =>
            att.fileType === "image" ? (
              <div key={i} className="relative group">
                <img src={att.url} alt={att.name} className="w-14 h-14 object-cover rounded-lg border border-gray-200" />
                <button
                  type="button"
                  onClick={() => onRemoveExisting(i)}
                  className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full text-xs hidden group-hover:flex items-center justify-center"
                >×</button>
              </div>
            ) : (
              <div key={i} className="relative group flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg">
                <span className="text-xs text-gray-600 max-w-[100px] truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => onRemoveExisting(i)}
                  className="text-gray-300 hover:text-red-500 transition-colors text-xs"
                >×</button>
              </div>
            )
          )}
          {pendingFiles.map((f, i) => (
            <div key={i} className="relative group">
              {f.type.startsWith("image/") ? (
                <img src={URL.createObjectURL(f)} alt={f.name} className="w-14 h-14 object-cover rounded-lg border border-blue-200 opacity-80" />
              ) : (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-blue-50 border border-blue-200 rounded-lg">
                  <span className="text-xs text-blue-600 max-w-[100px] truncate">{f.name}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => onRemovePending(i)}
                className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full text-xs hidden group-hover:flex items-center justify-center"
              >×</button>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-gray-600 transition-colors"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
        </svg>
        파일 첨부 또는 Ctrl+V로 붙여넣기
      </button>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={e => e.target.files && onFileSelect(e.target.files)}
      />
    </div>
  );
}

// ─── AddEditModal ─────────────────────────────────────────────────────────────
function AddEditModal({
  form, setForm, pendingFiles, setPendingFiles,
  settings, projects, saving, isEdit,
  onSave, onClose, onAddTag, fileInputRef,
}: {
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  pendingFiles: File[];
  setPendingFiles: React.Dispatch<React.SetStateAction<File[]>>;
  settings: AccountingSettings;
  projects: Project[];
  saving: boolean;
  isEdit: boolean;
  onSave: () => void;
  onClose: () => void;
  onAddTag: (field: "counterparties" | "categories", value: string) => Promise<void>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [newCP, setNewCP] = useState("");
  const [newCat, setNewCat] = useState("");

  const set = (k: keyof FormState, v: unknown) =>
    setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900">{isEdit ? "내역 수정" : "내역 추가"}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>

        <div className="px-6 py-5 space-y-0">
          {/* 날짜 + 구분 */}
          <div className="flex gap-4 mb-4">
            <div className="flex-1">
              <label className="block text-xs font-medium text-gray-500 mb-1.5">날짜</label>
              <input
                type="date"
                value={form.date}
                onChange={e => set("date", e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-200"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1.5">구분</label>
              <ToggleGroup
                options={["입금", "출금"] as EntryType[]}
                value={form.type}
                onChange={v => set("type", v)}
                colors={{ 입금: "bg-blue-600 text-white", 출금: "bg-red-500 text-white" }}
              />
            </div>
          </div>

          {/* 프로젝트 */}
          <FormRow label="프로젝트 (선택)">
            <select
              value={form.projectId}
              onChange={e => set("projectId", e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-200"
            >
              <option value="">연결 안 함</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>{p.name} ({p.clientName})</option>
              ))}
            </select>
          </FormRow>

          {/* 거래처 */}
          <FormRow label="거래처">
            <TagSelect
              options={settings.counterparties}
              value={form.counterparty}
              onChange={v => set("counterparty", v)}
              onAddNew={v => onAddTag("counterparties", v)}
              newVal={newCP}
              setNewVal={setNewCP}
            />
          </FormRow>

          {/* 카테고리 */}
          <FormRow label="카테고리">
            <TagSelect
              options={settings.categories}
              value={form.category}
              onChange={v => set("category", v)}
              onAddNew={v => onAddTag("categories", v)}
              newVal={newCat}
              setNewVal={setNewCat}
            />
          </FormRow>

          {/* 내역 */}
          <FormRow label="내역">
            <input
              type="text"
              value={form.description}
              onChange={e => set("description", e.target.value)}
              placeholder="거래 내용을 입력하세요"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-200"
            />
          </FormRow>

          {/* 금액 + 결제방법 */}
          <div className="flex gap-4 mb-4">
            <div className="flex-1">
              <label className="block text-xs font-medium text-gray-500 mb-1.5">금액</label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.amount}
                  onChange={e => set("amount", e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="0"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 pr-8 text-sm focus:outline-none focus:ring-2 focus:ring-gray-200 tabular-nums"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1.5">결제방법</label>
              <ToggleGroup
                options={["카드", "계좌이체", "현금"] as PaymentMethod[]}
                value={form.paymentMethod}
                onChange={v => set("paymentMethod", v)}
              />
            </div>
          </div>

          {/* 세금계산서 */}
          <div className="mb-4">
            <label className="flex items-center gap-2 cursor-pointer w-fit">
              <input
                type="checkbox"
                checked={form.taxInvoice}
                onChange={e => set("taxInvoice", e.target.checked)}
                className="w-4 h-4 rounded"
              />
              <span className="text-sm text-gray-700">세금계산서 발행</span>
            </label>
          </div>

          {/* 첨부파일 */}
          <FormRow label="첨부파일">
            <AttachmentZone
              existingAttachments={form.existingAttachments}
              pendingFiles={pendingFiles}
              fileInputRef={fileInputRef}
              onRemoveExisting={i => set("existingAttachments", form.existingAttachments.filter((_, idx) => idx !== i))}
              onRemovePending={i => setPendingFiles(f => f.filter((_, idx) => idx !== i))}
              onFileSelect={files => setPendingFiles(f => [...f, ...Array.from(files)])}
            />
          </FormRow>

          {/* 비고 */}
          <FormRow label="비고">
            <textarea
              value={form.note}
              onChange={e => set("note", e.target.value)}
              placeholder="메모"
              rows={2}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-200 resize-y min-h-[60px]"
            />
          </FormRow>

          {/* Actions */}
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors"
            >
              취소
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving || !form.date || !form.description || !form.amount}
              className="flex-1 px-4 py-2.5 bg-gray-900 text-white rounded-xl text-sm font-medium hover:bg-gray-700 transition-colors disabled:opacity-40"
            >
              {saving ? "저장 중..." : isEdit ? "수정" : "저장"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── SettingsModal ────────────────────────────────────────────────────────────
function SettingsModal({
  settingsEdit, setSettingsEdit, onSave, onClose,
}: {
  settingsEdit: AccountingSettings;
  setSettingsEdit: React.Dispatch<React.SetStateAction<AccountingSettings>>;
  onSave: () => void;
  onClose: () => void;
}) {
  const [newCP, setNewCP] = useState("");
  const [newCat, setNewCat] = useState("");

  function addItem(field: "counterparties" | "categories", val: string) {
    if (!val.trim() || settingsEdit[field].includes(val.trim())) return;
    setSettingsEdit(s => ({ ...s, [field]: [...s[field], val.trim()] }));
  }

  function removeItem(field: "counterparties" | "categories", i: number) {
    setSettingsEdit(s => ({ ...s, [field]: s[field].filter((_, idx) => idx !== i) }));
  }

  function TagList({ field, items, newVal, setNewVal }: {
    field: "counterparties" | "categories";
    items: string[];
    newVal: string;
    setNewVal: (v: string) => void;
  }) {
    return (
      <div className="flex flex-wrap gap-1.5 items-center">
        {items.map((item, i) => (
          <span key={i} className="flex items-center gap-1 px-3 py-1 bg-gray-100 rounded-full text-xs text-gray-700">
            {item}
            <button
              type="button"
              onClick={() => removeItem(field, i)}
              className="text-gray-400 hover:text-red-500 transition-colors ml-0.5 leading-none"
            >×</button>
          </span>
        ))}
        <div className="flex items-center gap-1">
          <input
            value={newVal}
            onChange={e => setNewVal(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && newVal.trim()) {
                e.preventDefault();
                addItem(field, newVal.trim());
                setNewVal("");
              }
            }}
            placeholder="직접 입력"
            className="text-xs px-2 py-1 border border-gray-200 rounded-lg focus:outline-none focus:border-gray-500 text-gray-700 w-20"
          />
          <button
            type="button"
            onClick={() => { if (newVal.trim()) { addItem(field, newVal.trim()); setNewVal(""); } }}
            disabled={!newVal.trim()}
            className="px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 rounded-lg text-gray-600 disabled:opacity-30 transition-colors font-medium"
          >+</button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900">회계 설정</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>
        <div className="px-6 py-5 space-y-5">
          <div>
            <p className="text-xs font-medium text-gray-500 mb-2">거래처 관리</p>
            <TagList field="counterparties" items={settingsEdit.counterparties} newVal={newCP} setNewVal={setNewCP} />
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500 mb-2">카테고리 관리</p>
            <TagList field="categories" items={settingsEdit.categories} newVal={newCat} setNewVal={setNewCat} />
          </div>
        </div>
        <div className="px-6 pb-5 flex gap-2">
          <button onClick={onClose} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors">취소</button>
          <button onClick={onSave} className="flex-1 px-4 py-2.5 bg-gray-900 text-white rounded-xl text-sm font-medium hover:bg-gray-700 transition-colors">저장</button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function AccountingClient() {
  const [entries, setEntries] = useState<AccountingEntry[]>([]);
  const [settings, setSettings] = useState<AccountingSettings>({ counterparties: [], categories: [] });
  const [projects, setProjects] = useState<Project[]>([]);
  const [monthFilter, setMonthFilter] = useState(currentMonth);
  const [projectFilter, setProjectFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [counterpartyFilter, setCounterpartyFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<"" | EntryType>("");
  const [showModal, setShowModal] = useState(false);
  const [editEntry, setEditEntry] = useState<AccountingEntry | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsEdit, setSettingsEdit] = useState<AccountingSettings>({ counterparties: [], categories: [] });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { lb, openLb, closeLb, prevLb, nextLb } = useLightbox();

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, "accountingEntries"), orderBy("date", "desc")),
      snap => setEntries(snap.docs.map(d => ({ id: d.id, ...d.data() } as AccountingEntry)))
    );
    getDoc(doc(db, "accountingSettings", "main")).then(snap => {
      if (snap.exists()) setSettings(snap.data() as AccountingSettings);
    });
    const unsubP = onSnapshot(
      query(collection(db, "projects"), orderBy("createdAt", "desc")),
      snap => setProjects(snap.docs.map(d => ({ id: d.id, name: d.data().name, clientName: d.data().clientName })))
    );
    return () => { unsub(); unsubP(); };
  }, []);

  // Paste handler
  useEffect(() => {
    if (!showModal) return;
    const handler = (e: ClipboardEvent) => {
      const imageItems = Array.from(e.clipboardData?.items || []).filter(i => i.type.startsWith("image/"));
      if (!imageItems.length) return;
      const files = imageItems.map(i => {
        const blob = i.getAsFile()!;
        return new File([blob], `paste_${Date.now()}.png`, { type: "image/png" });
      });
      setPendingFiles(prev => [...prev, ...files]);
    };
    window.addEventListener("paste", handler);
    return () => window.removeEventListener("paste", handler);
  }, [showModal]);

  const filtered = entries.filter(e => {
    if (monthFilter && !e.date.startsWith(monthFilter)) return false;
    if (projectFilter && e.projectId !== projectFilter) return false;
    if (typeFilter && e.type !== typeFilter) return false;
    if (categoryFilter && e.category !== categoryFilter) return false;
    if (counterpartyFilter && e.counterparty !== counterpartyFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (
        !e.description?.toLowerCase().includes(q) &&
        !e.counterparty?.toLowerCase().includes(q) &&
        !e.category?.toLowerCase().includes(q) &&
        !e.note?.toLowerCase().includes(q)
      ) return false;
    }
    return true;
  });

  const totalIn = filtered.filter(e => e.type === "입금").reduce((s, e) => s + (e.amount || 0), 0);
  const totalOut = filtered.filter(e => e.type === "출금").reduce((s, e) => s + (e.amount || 0), 0);
  const net = totalIn - totalOut;

  function openAdd() {
    setEditEntry(null);
    setForm(emptyForm());
    setPendingFiles([]);
    setShowModal(true);
  }

  function openEdit(entry: AccountingEntry) {
    setEditEntry(entry);
    setForm({
      date: entry.date,
      type: entry.type,
      projectId: entry.projectId || "",
      counterparty: entry.counterparty || "",
      category: entry.category || "",
      description: entry.description || "",
      amount: entry.amount?.toString() || "",
      paymentMethod: entry.paymentMethod || "카드",
      taxInvoice: entry.taxInvoice || false,
      note: entry.note || "",
      existingAttachments: entry.attachments || [],
    });
    setPendingFiles([]);
    setShowModal(true);
  }

  async function uploadFile(file: File, entryId: string): Promise<Attachment> {
    const name = file.name.startsWith("paste_") ? `image_${Date.now()}.png` : file.name;
    const r = sRef(storage, `accounting/${entryId}/${Date.now()}_${name}`);
    await uploadBytes(r, file);
    const url = await getDownloadURL(r);
    return { name, url, fileType: file.type.startsWith("image/") ? "image" : "file" };
  }

  async function saveEntry() {
    if (!form.date || !form.description || !form.amount) return;
    setSaving(true);
    try {
      const amount = parseInt(form.amount.replace(/[^0-9]/g, "")) || 0;

      if (editEntry) {
        const newAtts = await Promise.all(pendingFiles.map(f => uploadFile(f, editEntry.id)));
        await updateDoc(doc(db, "accountingEntries", editEntry.id), {
          date: form.date,
          type: form.type,
          projectId: form.projectId,
          counterparty: form.counterparty,
          category: form.category,
          description: form.description,
          amount,
          paymentMethod: form.paymentMethod,
          taxInvoice: form.taxInvoice,
          attachments: [...form.existingAttachments, ...newAtts],
          note: form.note,
        });
      } else {
        const newRef = doc(collection(db, "accountingEntries"));
        const newAtts = await Promise.all(pendingFiles.map(f => uploadFile(f, newRef.id)));
        await setDoc(newRef, {
          date: form.date,
          type: form.type,
          projectId: form.projectId,
          counterparty: form.counterparty,
          category: form.category,
          description: form.description,
          amount,
          paymentMethod: form.paymentMethod,
          taxInvoice: form.taxInvoice,
          attachments: newAtts,
          note: form.note,
          createdAt: serverTimestamp(),
        });
      }
      setShowModal(false);
    } finally {
      setSaving(false);
    }
  }

  async function deleteEntry(entry: AccountingEntry) {
    if (!confirm(`"${entry.description}" 내역을 삭제하시겠습니까?`)) return;
    await deleteDoc(doc(db, "accountingEntries", entry.id));
  }

  async function addNewTag(field: "counterparties" | "categories", value: string) {
    if (!value.trim() || settings[field].includes(value.trim())) return;
    const updated = { ...settings, [field]: [...settings[field], value.trim()] };
    await setDoc(doc(db, "accountingSettings", "main"), updated);
    setSettings(updated);
  }

  async function saveSettings() {
    await setDoc(doc(db, "accountingSettings", "main"), settingsEdit);
    setSettings({ ...settingsEdit });
    setShowSettings(false);
  }

  function openSettingsModal() {
    setSettingsEdit({ counterparties: [...settings.counterparties], categories: [...settings.categories] });
    setShowSettings(true);
  }

  const projectLabel = (id: string) => {
    const p = projects.find(p => p.id === id);
    return p ? `${p.name} (${p.clientName})` : "";
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Page header */}
      <div className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <h1 className="text-lg font-bold text-gray-900">회계관리</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={openSettingsModal}
            title="설정"
            className="p-2 text-gray-400 hover:text-gray-600 transition-colors rounded-lg hover:bg-gray-50"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
          <button
            onClick={openAdd}
            className="bg-gray-900 text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-700 transition-colors"
          >
            + 내역 추가
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-6">
        {/* Filters */}
        <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6 space-y-3">
          {/* Row 1: 검색 + 월 */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[180px]">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35m0 0A7 7 0 1116.65 16.65z" />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="내역, 거래처, 카테고리 검색..."
                className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-200"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="month"
                value={monthFilter}
                onChange={e => setMonthFilter(e.target.value)}
                className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-200 bg-white"
              />
              {monthFilter && (
                <button onClick={() => setMonthFilter("")} className="text-xs text-gray-400 hover:text-gray-700 px-2 py-2 border border-gray-200 rounded-lg bg-white whitespace-nowrap">전체 월</button>
              )}
            </div>
          </div>
          {/* Row 2: 구분, 거래처, 카테고리, 프로젝트 */}
          <div className="flex flex-wrap items-center gap-2">
            {/* 구분 */}
            {(["", "입금", "출금"] as const).map(v => (
              <button key={v} onClick={() => setTypeFilter(v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  typeFilter === v
                    ? v === "입금" ? "bg-blue-600 text-white" : v === "출금" ? "bg-red-500 text-white" : "bg-gray-900 text-white"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}>
                {v === "" ? "전체" : v}
              </button>
            ))}
            <div className="w-px h-5 bg-gray-200 mx-1" />
            <select value={counterpartyFilter} onChange={e => setCounterpartyFilter(e.target.value)}
              className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-200 bg-white">
              <option value="">전체 거래처</option>
              {settings.counterparties.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}
              className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-200 bg-white">
              <option value="">전체 카테고리</option>
              {settings.categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={projectFilter} onChange={e => setProjectFilter(e.target.value)}
              className="border border-gray-200 rounded-lg px-3 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-200 bg-white">
              <option value="">전체 프로젝트</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name} ({p.clientName})</option>)}
            </select>
            {(searchQuery || !monthFilter || typeFilter || categoryFilter || counterpartyFilter || projectFilter) && (
              <button onClick={() => { setSearchQuery(""); setMonthFilter(currentMonth); setTypeFilter(""); setCategoryFilter(""); setCounterpartyFilter(""); setProjectFilter(""); }}
                className="text-xs text-red-400 hover:text-red-600 px-2 py-1.5">초기화</button>
            )}
          </div>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="bg-white rounded-xl border border-gray-200 px-5 py-4">
            <div className="text-xs text-gray-400 mb-1.5">총 입금</div>
            <div className="text-xl font-bold text-blue-600 tabular-nums">{fmtAmount(totalIn)}</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 px-5 py-4">
            <div className="text-xs text-gray-400 mb-1.5">총 출금</div>
            <div className="text-xl font-bold text-red-500 tabular-nums">{fmtAmount(totalOut)}</div>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 px-5 py-4">
            <div className="text-xs text-gray-400 mb-1.5">순이익</div>
            <div className={`text-xl font-bold tabular-nums ${net >= 0 ? "text-green-600" : "text-red-500"}`}>
              {net >= 0 ? "+" : ""}{fmtAmount(net)}
            </div>
          </div>
        </div>

        {/* Entry table */}
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          {filtered.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-400">해당 기간에 내역이 없습니다.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[700px]">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-400 w-20">날짜</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-400 w-14">구분</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-400 w-28">거래처</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-400 w-24">카테고리</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-400">내역</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-gray-400 w-28">금액</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-gray-400 w-20">결제</th>
                    <th className="text-center px-4 py-3 text-xs font-medium text-gray-400 w-14">세금</th>
                    <th className="px-4 py-3 w-14"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(entry => (
                    <Fragment key={entry.id}>
                      <tr
                        className="border-b border-gray-50 hover:bg-gray-50 cursor-pointer transition-colors"
                        onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                      >
                        <td className="px-4 py-3 text-gray-500 tabular-nums text-xs">{entry.date.slice(5)}</td>
                        <td className="px-4 py-3">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                            entry.type === "입금" ? "bg-blue-50 text-blue-600" : "bg-red-50 text-red-500"
                          }`}>
                            {entry.type}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-700 text-xs">{entry.counterparty}</td>
                        <td className="px-4 py-3 text-gray-500 text-xs">{entry.category}</td>
                        <td className="px-4 py-3 text-gray-800">{entry.description}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          <span className={entry.type === "입금" ? "text-blue-600" : "text-red-500"}>
                            {entry.type === "출금" ? "−" : "+"}{fmtAmount(entry.amount)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-gray-500 text-xs">{entry.paymentMethod}</td>
                        <td className="px-4 py-3 text-center">
                          {entry.taxInvoice && <span className="inline-block w-2 h-2 rounded-full bg-green-400"></span>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1" onClick={e => e.stopPropagation()}>
                            <button
                              onClick={() => openEdit(entry)}
                              className="p-1.5 text-gray-300 hover:text-gray-600 transition-colors rounded"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                              </svg>
                            </button>
                            <button
                              onClick={() => deleteEntry(entry)}
                              className="p-1.5 text-gray-300 hover:text-red-500 transition-colors rounded"
                            >
                              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {expandedId === entry.id && (
                        <tr className="bg-gray-50/70">
                          <td colSpan={9} className="px-4 py-3">
                            <div className="pl-6 space-y-2">
                              {entry.projectId && (
                                <p className="text-xs text-gray-500">
                                  <span className="font-medium text-gray-600">프로젝트:</span> {projectLabel(entry.projectId)}
                                </p>
                              )}
                              {entry.note && <p className="text-xs text-gray-600">{entry.note}</p>}
                              {entry.attachments?.length > 0 && (
                                <div className="flex flex-wrap gap-2">
                                  {entry.attachments.map((att, i) =>
                                    att.fileType === "image" ? (
                                      <img
                                        key={i}
                                        src={att.url}
                                        alt={att.name}
                                        className="w-16 h-16 object-cover rounded-lg cursor-pointer border border-gray-200 hover:opacity-80 transition-opacity"
                                        onClick={() => {
                                          const imgs = entry.attachments.filter(a => a.fileType === "image").map(a => a.url);
                                          const idx = entry.attachments.filter(a => a.fileType === "image").indexOf(att);
                                          openLb(imgs, idx);
                                        }}
                                      />
                                    ) : (
                                      <a
                                        key={i}
                                        href={att.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 hover:bg-gray-50 transition-colors"
                                      >
                                        <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                                        </svg>
                                        {att.name}
                                      </a>
                                    )
                                  )}
                                </div>
                              )}
                              {!entry.projectId && !entry.note && !entry.attachments?.length && (
                                <p className="text-xs text-gray-400">추가 정보 없음</p>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {showModal && (
        <AddEditModal
          form={form}
          setForm={setForm}
          pendingFiles={pendingFiles}
          setPendingFiles={setPendingFiles}
          settings={settings}
          projects={projects}
          saving={saving}
          isEdit={!!editEntry}
          onSave={saveEntry}
          onClose={() => setShowModal(false)}
          onAddTag={addNewTag}
          fileInputRef={fileInputRef}
        />
      )}

      {showSettings && (
        <SettingsModal
          settingsEdit={settingsEdit}
          setSettingsEdit={setSettingsEdit}
          onSave={saveSettings}
          onClose={() => setShowSettings(false)}
        />
      )}

      <Lightbox lb={lb} onClose={closeLb} onPrev={prevLb} onNext={nextLb} />
    </div>
  );
}
