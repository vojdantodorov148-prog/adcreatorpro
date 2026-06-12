import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, Plus, Pencil, Trash2, Save } from 'lucide-react';
import { AdStyle } from '../constants';
import { saveAdStyle, deleteAdStyle, slugify } from '../lib/adStyles';
import { cn } from '../lib/utils';

interface Props {
  styles: AdStyle[];
  isAdmin: boolean;
  onClose: () => void;
  onChanged: () => void; // reload styles after a write
}

const blank = (): AdStyle => ({ id: '', name: '', description: '', promptSuffix: '' });

export default function AdStylesManager({ styles, isAdmin, onClose, onChanged }: Props) {
  const [editing, setEditing] = useState<AdStyle | null>(null);
  const [busy, setBusy] = useState(false);

  const startAdd = () => setEditing({ ...blank(), order: Date.now() });
  const startEdit = (s: AdStyle) => setEditing({ ...s });

  const save = async () => {
    if (!editing || !editing.name.trim() || !editing.promptSuffix.trim()) return;
    setBusy(true);
    try {
      const toSave: AdStyle = { ...editing, id: editing.id || slugify(editing.name) };
      await saveAdStyle(toSave);
      setEditing(null);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: AdStyle) => {
    if (!window.confirm(`Delete the "${s.name}" style for everyone on the team?`)) return;
    setBusy(true);
    try {
      await deleteAdStyle(s.id);
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-white w-full max-w-2xl max-h-[85vh] rounded-3xl border border-[#E4E3E0] shadow-xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-8 py-6 border-b border-[#F5F5F0]">
          <div>
            <h2 className="text-2xl font-light italic font-serif">Ad Styles</h2>
            <p className="text-[10px] uppercase tracking-widest font-bold text-[#8E9299] mt-1">
              Shared across the team{isAdmin ? '' : ' · read-only'}
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-[#5A5A40] hover:bg-[#F5F5F0]">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-8 py-6 space-y-4">
          {editing ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Style Name</label>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. News Format"
                  className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 outline-none focus:ring-2 focus:ring-[#5A5A40]"
                />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Short Description</label>
                <input
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  placeholder="e.g. Styled like a breaking-news segment."
                  className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 outline-none focus:ring-2 focus:ring-[#5A5A40]"
                />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Prompt</label>
                <textarea
                  value={editing.promptSuffix}
                  onChange={(e) => setEditing({ ...editing, promptSuffix: e.target.value })}
                  placeholder="Describe how the ad should look. This is appended to the generation prompt."
                  className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 text-sm leading-relaxed outline-none focus:ring-2 focus:ring-[#5A5A40] min-h-[140px] resize-none"
                />
              </div>
              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={save}
                  disabled={busy || !editing.name.trim() || !editing.promptSuffix.trim()}
                  className={cn(
                    'flex items-center gap-2 px-6 py-3 rounded-xl font-bold uppercase tracking-widest text-[10px] transition-all',
                    busy || !editing.name.trim() || !editing.promptSuffix.trim()
                      ? 'bg-[#E4E3E0] text-[#8E9299] cursor-not-allowed'
                      : 'bg-[#5A5A40] text-white hover:bg-[#4A4A30]'
                  )}
                >
                  <Save size={14} /> Save Style
                </button>
                <button
                  onClick={() => setEditing(null)}
                  className="text-[10px] uppercase tracking-widest font-bold text-[#8E9299] hover:text-[#5A5A40]"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              {isAdmin && (
                <button
                  onClick={startAdd}
                  className="w-full flex items-center justify-center gap-2 py-4 rounded-xl border-2 border-dashed border-[#E4E3E0] hover:border-[#5A5A40] text-[#5A5A40] font-bold uppercase tracking-widest text-[10px] transition-all"
                >
                  <Plus size={14} /> Add New Style
                </button>
              )}
              {styles.map((s) => (
                <div key={s.id} className="p-4 rounded-xl border border-[#E4E3E0] bg-white">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-widest font-bold text-[#5A5A40]">{s.name}</p>
                      <p className="text-xs text-[#8E9299] mt-0.5">{s.description}</p>
                      <p className="text-[11px] text-[#141414] mt-2 leading-relaxed line-clamp-2">{s.promptSuffix}</p>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => startEdit(s)} className="p-2 rounded-lg text-[#5A5A40] hover:bg-[#F5F5F0]" title="Edit">
                          <Pencil size={14} />
                        </button>
                        <button onClick={() => remove(s)} className="p-2 rounded-lg text-[#8E9299] hover:text-red-500 hover:bg-red-50" title="Delete">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {styles.length === 0 && (
                <p className="text-center text-sm text-[#8E9299] py-8">No styles yet.</p>
              )}
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}
