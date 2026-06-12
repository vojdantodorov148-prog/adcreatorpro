import React, { useState, useCallback, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence } from 'motion/react';
import { Upload, Image as ImageIcon, Loader2, CheckCircle2, AlertCircle, RefreshCw, Download, LogIn, User as UserIcon, History, Plus, Settings2, Save } from 'lucide-react';
import { AdStyle, MODEL_OPTIONS, RESOLUTION_OPTIONS, ADMIN_EMAIL } from '../constants';
import { cn } from '../lib/utils';
import { auth, db, googleProvider, signInWithPopup, onAuthStateChanged, handleFirestoreError, OperationType } from '../firebase';
import { collection, addDoc, Timestamp } from 'firebase/firestore';
import { User } from 'firebase/auth';
import CampaignHistory from './CampaignHistory';
import AdStylesManager from './AdStylesManager';
import ErrorBoundary from './ErrorBoundary';
import { loadAdStyles } from '../lib/adStyles';
import { uploadProductImages, generateAd, AspectRatio, Resolution } from '../lib/imageProvider';
import { rehostImage } from '../lib/storage';

interface AdVariant {
  imageUrl: string;
  loading: boolean;
  error?: string;
  progress?: number;
}

interface GeneratedAd {
  style: AdStyle;
  currentRatio: AspectRatio;
  variants: Record<AspectRatio, AdVariant | undefined>;
}

const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

export default function AdGenerator() {
  const [user, setUser] = useState<User | null>(null);
  const isAdmin = user?.email === ADMIN_EMAIL;

  const [adStyles, setAdStyles] = useState<AdStyle[]>([]);
  const [stylesLoading, setStylesLoading] = useState(true);
  const [showStylesManager, setShowStylesManager] = useState(false);

  const [briefFile, setBriefFile] = useState<File | null>(null);
  const [briefText, setBriefText] = useState('');
  const [productImageFiles, setProductImageFiles] = useState<File[]>([]);
  const [productUrls, setProductUrls] = useState<string[]>([]);

  const [headline, setHeadline] = useState('');
  const [campaignName, setCampaignName] = useState('');
  const [selectedLanguage, setSelectedLanguage] = useState('Macedonian');
  const [selectedModel, setSelectedModel] = useState(MODEL_OPTIONS[0].id);
  const [selectedResolution, setSelectedResolution] = useState<Resolution>('2K');

  const [ads, setAds] = useState<GeneratedAd[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');

  const [showCustomizer, setShowCustomizer] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedStyles, setSelectedStyles] = useState<Set<string>>(new Set());
  const [customPrompts, setCustomPrompts] = useState<Record<string, string>>({});

  // ---- Auth ----
  useEffect(() => onAuthStateChanged(auth, setUser), []);

  // ---- Load shared styles (seed defaults once if admin & empty) ----
  const reloadStyles = useCallback(async () => {
    setStylesLoading(true);
    try {
      const loaded = await loadAdStyles(isAdmin);
      setAdStyles(loaded);
      setSelectedStyles((prev) => {
        // keep prior selections; auto-select brand-new styles
        if (prev.size === 0) return new Set(loaded.map((s) => s.id));
        const next = new Set(prev);
        loaded.forEach((s) => { if (!prev.has(s.id) && !customPrompts[s.id]) next.add(s.id); });
        return next;
      });
      setCustomPrompts((prev) => {
        const next = { ...prev };
        loaded.forEach((s) => { if (next[s.id] === undefined) next[s.id] = s.promptSuffix; });
        return next;
      });
    } catch (e) {
      console.error('Failed to load styles', e);
    } finally {
      setStylesLoading(false);
    }
  }, [isAdmin, customPrompts]);

  useEffect(() => { reloadStyles(); /* eslint-disable-next-line */ }, [user]);

  const handleLogin = async () => {
    try { await signInWithPopup(auth, googleProvider); }
    catch (error) { console.error('Login error:', error); }
  };

  // ---- Dropzones ----
  const onDropBrief = useCallback(async (acceptedFiles: File[]) => {
    const f = acceptedFiles[0];
    if (!f) return;
    setBriefFile(f);
    if (f.type === 'text/plain') {
      const txt = await f.text();
      setBriefText((prev) => (prev ? prev + '\n\n' + txt : txt));
    }
  }, []);

  const onDropProduct = useCallback((acceptedFiles: File[]) => {
    setProductImageFiles((prev) => [...prev, ...acceptedFiles]);
    setProductUrls([]); // force re-upload on next generate
  }, []);

  const briefDropzone = useDropzone({
    onDrop: onDropBrief,
    accept: { 'text/plain': ['.txt'], 'application/pdf': ['.pdf'], 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'] },
    multiple: false,
  } as any);

  const productDropzone = useDropzone({
    onDrop: onDropProduct,
    accept: { 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'], 'image/webp': ['.webp'] },
    multiple: true,
  } as any);

  // ---- Prompt builder (flattens everything into one kie.ai prompt string) ----
  const buildPrompt = (style: AdStyle, promptSuffix: string, ratio: AspectRatio, hasProduct: boolean) => {
    const lang = selectedLanguage === 'Macedonian'
      ? `Target Language: Macedonian. CRITICAL: text in the ad MUST use the Macedonian Cyrillic alphabet. Macedonian is NOT Russian or Bulgarian — do NOT use 'ы', 'э', 'ъ', 'щ'. Use Macedonian letters where needed: Ѓ ѓ Ќ ќ Ѕ ѕ Љ љ Њ њ Џ џ. Render the headline "${headline}" EXACTLY, character for character. All labels/buttons in correct Macedonian.`
      : `Target Language: ${selectedLanguage}. ALL text in the ad (headline "${headline}", labels, CTA) MUST be in ${selectedLanguage}. Do not use any other language or look-alike scripts.`;
    return [
      `Ad creative style: ${style.name}. ${promptSuffix}`,
      `Headline to render in the ad: "${headline}"`,
      lang,
      briefText ? `Product brief / context: ${briefText}` : '',
      hasProduct
        ? `Use the supplied reference product image(s) as the EXACT product. Replicate the design, branding, colors, and shape precisely. The product is the hero of the ad. Do not invent a different product.`
        : '',
      `Produce a single finished advertising creative. Aspect ratio: ${ratio}.`,
    ].filter(Boolean).join('\n\n');
  };

  const ensureProductUrls = async (): Promise<string[]> => {
    if (productUrls.length > 0 || productImageFiles.length === 0) return productUrls;
    const dataUrls = await Promise.all(productImageFiles.map(fileToDataUrl));
    const urls = await uploadProductImages(dataUrls);
    setProductUrls(urls);
    return urls;
  };

  const runOne = async (index: number, style: AdStyle, urls: string[], ratio: AspectRatio) => {
    try {
      const prompt = buildPrompt(style, customPrompts[style.id] ?? style.promptSuffix, ratio, urls.length > 0);
      const kieUrl = await generateAd({
        model: selectedModel,
        prompt,
        imageUrls: urls,
        aspectRatio: ratio,
        resolution: selectedResolution,
        onProgress: (_state, progress) => {
          setAds((prev) => {
            const next = [...prev];
            const v = next[index]?.variants[ratio];
            if (v) next[index].variants[ratio] = { ...v, progress };
            return next;
          });
        },
      });
      setAds((prev) => {
        const next = [...prev];
        next[index].variants[ratio] = { imageUrl: kieUrl, loading: false };
        return next;
      });
    } catch (error: any) {
      setAds((prev) => {
        const next = [...prev];
        next[index].variants[ratio] = { imageUrl: '', loading: false, error: error.message || 'Failed to generate' };
        return next;
      });
    }
  };

  const handleGenerate = async () => {
    if (!headline || selectedStyles.size === 0) return;
    setIsGenerating(true);
    setSaveMsg('');

    const stylesToGenerate = adStyles.filter((s) => selectedStyles.has(s.id));
    setAds(stylesToGenerate.map((style) => ({
      style,
      currentRatio: '1:1',
      variants: { '1:1': { imageUrl: '', loading: true }, '9:16': undefined, '4:5': undefined },
    })));

    try {
      const urls = await ensureProductUrls();
      await Promise.all(stylesToGenerate.map((style, i) => runOne(i, style, urls, '1:1')));
    } catch (e: any) {
      // upload-level failure: mark all as errored
      setAds((prev) => prev.map((ad) => ({
        ...ad,
        variants: { ...ad.variants, '1:1': { imageUrl: '', loading: false, error: e.message || 'Upload failed' } },
      })));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleResize = async (adIndex: number, ratio: AspectRatio) => {
    const ad = ads[adIndex];
    if (ad.variants[ratio]) return;
    setAds((prev) => {
      const next = [...prev];
      next[adIndex] = { ...next[adIndex], currentRatio: ratio, variants: { ...next[adIndex].variants, [ratio]: { imageUrl: '', loading: true } } };
      return next;
    });
    const urls = await ensureProductUrls();
    await runOne(adIndex, ad.style, urls, ratio);
  };

  // ---- Save campaign (re-hosts images to Firebase Storage so history survives kie's 24h expiry) ----
  const saveCampaign = async () => {
    if (!user) { setSaveMsg('Log in to save.'); return; }
    if (!campaignName.trim()) { setSaveMsg('Add a campaign name first.'); return; }
    setIsSaving(true);
    setSaveMsg('Saving…');
    try {
      const items: { styleId: string; styleName: string; ratio: string; imageUrl: string }[] = [];
      for (const ad of ads) {
        const v = ad.variants[ad.currentRatio];
        if (!v?.imageUrl) continue;
        let durable = v.imageUrl;
        try { durable = await rehostImage(v.imageUrl, user.uid); }
        catch { /* fall back to the kie URL if re-host fails */ }
        items.push({ styleId: ad.style.id, styleName: ad.style.name, ratio: ad.currentRatio, imageUrl: durable });
      }
      await addDoc(collection(db, 'campaigns'), {
        userId: user.uid,
        name: campaignName,
        headline,
        language: selectedLanguage,
        model: selectedModel,
        resolution: selectedResolution,
        briefText,
        customPrompts,
        createdAt: Timestamp.now(),
        ads: items,
      });
      setSaveMsg(`Saved ${items.length} ad${items.length !== 1 ? 's' : ''}.`);
    } catch (error) {
      setSaveMsg('Save failed.');
      handleFirestoreError(error, OperationType.CREATE, 'campaigns');
    } finally {
      setIsSaving(false);
    }
  };

  const onSelectCampaign = (campaign: any) => {
    setCampaignName(campaign.name);
    setHeadline(campaign.headline);
    setSelectedLanguage(campaign.language);
    if (campaign.model) setSelectedModel(campaign.model);
    if (campaign.resolution) setSelectedResolution(campaign.resolution);
    setBriefText(campaign.briefText || '');
    setCustomPrompts((prev) => ({ ...prev, ...(campaign.customPrompts || {}) }));
    setAds((campaign.ads || []).map((ad: any) => {
      const style = adStyles.find((s) => s.id === ad.styleId)
        || { id: ad.styleId, name: ad.styleName || ad.styleId, description: '', promptSuffix: '' };
      const ratio = ad.ratio as AspectRatio;
      return {
        style,
        currentRatio: ratio,
        variants: {
          '1:1': ratio === '1:1' ? { imageUrl: ad.imageUrl, loading: false } : undefined,
          '9:16': ratio === '9:16' ? { imageUrl: ad.imageUrl, loading: false } : undefined,
          '4:5': ratio === '4:5' ? { imageUrl: ad.imageUrl, loading: false } : undefined,
        },
      };
    }));
    setShowHistory(false);
  };

  const downloadAd = (imageUrl: string, styleName: string, ratio: string) => {
    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = `ad-${styleName.toLowerCase().replace(/\s+/g, '-')}-${ratio.replace(':', 'x')}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleStyle = (id: string) => setSelectedStyles((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const selectAllStyles = () => setSelectedStyles(new Set(adStyles.map((s) => s.id)));
  const deselectAllStyles = () => setSelectedStyles(new Set());

  const hasResults = ads.some((a) => a.variants[a.currentRatio]?.imageUrl);

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F5F5F4] text-[#141414] font-sans p-6 md:p-12">
        <div className="max-w-7xl mx-auto space-y-12">
          {/* Header */}
          <header className="flex flex-col md:flex-row md:items-end justify-between gap-8">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[#5A5A40] uppercase tracking-widest text-xs font-semibold">
                <ImageIcon size={16} />
                <span>Ad Creator Pro</span>
              </div>
              <h1 className="text-5xl md:text-7xl font-light tracking-tight leading-none">
                Generate <br />
                <span className="italic font-serif">Creative Ads</span>
              </h1>
              <p className="text-lg text-[#5A5A40] max-w-2xl">
                Powered by <span className="font-bold">Nano Banana Pro</span> via kie.ai. Upload a product brief and photo to generate high-fidelity ad creatives.
              </p>
            </div>

            <div className="flex items-center gap-4">
              <button
                onClick={() => setShowStylesManager(true)}
                className="flex items-center gap-2 px-6 py-3 bg-white text-[#5A5A40] border border-[#E4E3E0] rounded-2xl font-bold uppercase tracking-widest text-[10px] hover:bg-[#F5F5F0] transition-all shadow-sm"
                title="Manage shared ad styles"
              >
                <Settings2 size={16} />
                <span>Styles</span>
              </button>

              {user ? (
                <div className="flex items-center gap-4 bg-white px-6 py-3 rounded-2xl border border-[#E4E3E0] shadow-sm">
                  <div className="flex items-center gap-3">
                    {user.photoURL ? (
                      <img src={user.photoURL} alt={user.displayName || ''} className="w-8 h-8 rounded-full" referrerPolicy="no-referrer" />
                    ) : (
                      <div className="w-8 h-8 bg-[#F5F5F0] rounded-full flex items-center justify-center">
                        <UserIcon size={16} className="text-[#5A5A40]" />
                      </div>
                    )}
                    <div className="hidden sm:block">
                      <p className="text-[10px] uppercase tracking-widest font-bold text-[#8E9299]">Logged in as</p>
                      <p className="text-xs font-bold">{user.displayName || user.email}</p>
                    </div>
                  </div>
                  <div className="h-8 w-px bg-[#F5F5F0]" />
                  <button
                    onClick={() => setShowHistory(!showHistory)}
                    className={cn('p-2 rounded-lg transition-all', showHistory ? 'bg-[#5A5A40] text-white' : 'text-[#5A5A40] hover:bg-[#F5F5F0]')}
                    title="Campaign History"
                  >
                    <History size={20} />
                  </button>
                  <button onClick={() => auth.signOut()} className="text-[10px] uppercase tracking-widest font-bold text-red-500 hover:text-red-600 transition-colors">
                    Logout
                  </button>
                </div>
              ) : (
                <button onClick={handleLogin} className="flex items-center gap-2 px-6 py-3 bg-white text-[#5A5A40] border border-[#E4E3E0] rounded-2xl font-bold uppercase tracking-widest text-xs hover:bg-[#F5F5F0] transition-all shadow-sm">
                  <LogIn size={16} />
                  <span>Login to Save History</span>
                </button>
              )}
            </div>
          </header>

          <AnimatePresence mode="wait">
            {showHistory ? (
              <motion.div key="history" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
                <div className="bg-white p-8 rounded-3xl border border-[#E4E3E0] shadow-sm space-y-8">
                  <div className="flex items-center justify-between">
                    <h2 className="text-3xl font-light italic font-serif">Your Campaign Gallery</h2>
                    <button onClick={() => setShowHistory(false)} className="flex items-center gap-2 px-4 py-2 bg-[#F5F5F0] text-[#5A5A40] rounded-xl font-bold uppercase tracking-widest text-[10px] hover:bg-[#E4E3E0] transition-all">
                      <Plus size={14} /><span>New Campaign</span>
                    </button>
                  </div>
                  <CampaignHistory onSelectCampaign={onSelectCampaign} />
                </div>
              </motion.div>
            ) : (
              <motion.div key="generator" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-1 space-y-6">
                  <div className="bg-white p-8 rounded-3xl shadow-sm border border-[#E4E3E0] space-y-6">
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Campaign Name</label>
                        <input type="text" value={campaignName} onChange={(e) => setCampaignName(e.target.value)} placeholder="e.g. Multi Collagen — MK" className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 focus:ring-2 focus:ring-[#5A5A40] transition-all outline-none" />
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">1. Product Brief (Context)</label>
                        <div className="space-y-3">
                          <textarea value={briefText} onChange={(e) => setBriefText(e.target.value)} placeholder="Describe your product, target audience, and key benefits…" className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 text-xs focus:ring-2 focus:ring-[#5A5A40] transition-all outline-none min-h-[100px] resize-none" />
                          <div {...briefDropzone.getRootProps()} className={cn('border-2 border-dashed rounded-2xl p-4 transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-2', briefDropzone.isDragActive ? 'border-[#5A5A40] bg-[#F5F5F0]' : 'border-[#E4E3E0] hover:border-[#5A5A40]')}>
                            <input {...briefDropzone.getInputProps()} />
                            <Upload size={16} className="text-[#5A5A40]" />
                            {briefFile ? (
                              <p className="text-[10px] font-medium truncate max-w-[200px]">{briefFile.name}{briefFile.type !== 'text/plain' ? ' (image model reads text only)' : ''}</p>
                            ) : (
                              <p className="text-[9px] font-medium text-[#8E9299]">Drop a .txt brief (read into context)</p>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">2. Your Product (Photos)</label>
                          {productImageFiles.length > 0 && (
                            <button onClick={() => { setProductImageFiles([]); setProductUrls([]); }} className="text-[8px] uppercase tracking-widest font-bold text-red-500 hover:text-red-700">Clear Images</button>
                          )}
                        </div>
                        <div {...productDropzone.getRootProps()} className={cn('border-2 border-dashed rounded-2xl p-6 transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-2', productDropzone.isDragActive ? 'border-[#5A5A40] bg-[#F5F5F0]' : 'border-[#E4E3E0] hover:border-[#5A5A40]')}>
                          <input {...productDropzone.getInputProps()} />
                          <ImageIcon size={20} className="text-[#5A5A40]" />
                          {productImageFiles.length > 0 ? (
                            <div className="flex flex-wrap gap-2 justify-center mt-2">
                              {productImageFiles.map((file, i) => (
                                <img key={i} src={URL.createObjectURL(file)} alt={`Product ${i + 1}`} className="w-12 h-12 rounded-lg object-cover border border-[#E4E3E0]" />
                              ))}
                              <div className="w-12 h-12 rounded-lg border-2 border-dashed border-[#E4E3E0] hover:border-[#5A5A40] flex items-center justify-center">
                                <Plus size={16} className="text-[#5A5A40]" />
                              </div>
                            </div>
                          ) : (
                            <p className="text-[10px] font-medium">Drop your product photos here</p>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Headline</label>
                        <span className="text-[8px] text-[#8E9299] italic">Shorter headlines render better</span>
                      </div>
                      <input type="text" value={headline} onChange={(e) => setHeadline(e.target.value)} placeholder="e.g. Зошто колагенот не ти работеше" className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 focus:ring-2 focus:ring-[#5A5A40] transition-all outline-none" />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Language</label>
                        <select value={selectedLanguage} onChange={(e) => setSelectedLanguage(e.target.value)} className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 focus:ring-2 focus:ring-[#5A5A40] transition-all outline-none appearance-none cursor-pointer">
                          {['Macedonian', 'Bulgarian', 'Romanian', 'Croatian', 'Slovenian', 'Slovak', 'Hungarian', 'Greek', 'English', 'French', 'German', 'Russian'].map((lang) => (
                            <option key={lang} value={lang}>{lang}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Resolution</label>
                        <select value={selectedResolution} onChange={(e) => setSelectedResolution(e.target.value as Resolution)} className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 focus:ring-2 focus:ring-[#5A5A40] transition-all outline-none appearance-none cursor-pointer">
                          {RESOLUTION_OPTIONS.map((r) => (<option key={r.id} value={r.id}>{r.label}</option>))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">Model</label>
                      <select value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} className="w-full bg-[#F5F5F0] border-none rounded-xl p-4 focus:ring-2 focus:ring-[#5A5A40] transition-all outline-none appearance-none cursor-pointer">
                        {MODEL_OPTIONS.map((m) => (<option key={m.id} value={m.id}>{m.label} — {m.note}</option>))}
                      </select>
                    </div>

                    <button
                      onClick={handleGenerate}
                      disabled={!headline || isGenerating || selectedStyles.size === 0}
                      className={cn('w-full py-4 rounded-xl font-bold uppercase tracking-widest text-xs transition-all flex items-center justify-center gap-2', (!headline || isGenerating || selectedStyles.size === 0) ? 'bg-[#E4E3E0] text-[#8E9299] cursor-not-allowed' : 'bg-[#5A5A40] text-white hover:bg-[#4A4A30] shadow-lg shadow-[#5A5A40]/20')}
                    >
                      {isGenerating ? (<><Loader2 className="animate-spin" size={16} />Generating…</>) : (<><RefreshCw size={16} />Generate {selectedStyles.size} Ad{selectedStyles.size !== 1 ? 's' : ''}</>)}
                    </button>

                    {hasResults && (
                      <button onClick={saveCampaign} disabled={isSaving} className={cn('w-full py-3 rounded-xl font-bold uppercase tracking-widest text-[10px] transition-all flex items-center justify-center gap-2 border', isSaving ? 'bg-[#E4E3E0] text-[#8E9299] border-[#E4E3E0]' : 'bg-white text-[#5A5A40] border-[#E4E3E0] hover:bg-[#F5F5F0]')}>
                        {isSaving ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
                        {saveMsg || 'Save Campaign to History'}
                      </button>
                    )}

                    <div className="pt-4 border-t border-[#F5F5F0]">
                      <button onClick={() => setShowCustomizer(!showCustomizer)} className="w-full flex items-center justify-between text-[10px] uppercase tracking-widest font-bold text-[#5A5A40] hover:text-[#4A4A30] transition-colors">
                        <span>Select & Customize Styles ({stylesLoading ? '…' : adStyles.length})</span>
                        <motion.div animate={{ rotate: showCustomizer ? 180 : 0 }}><Upload size={12} className="rotate-180" /></motion.div>
                      </button>

                      <AnimatePresence>
                        {showCustomizer && (
                          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                            <div className="pt-4 space-y-4 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                              <div className="flex items-center gap-2 pb-2 border-b border-[#F5F5F0]">
                                <button onClick={selectAllStyles} className="text-[9px] uppercase tracking-widest font-bold text-[#5A5A40] hover:text-[#4A4A30]">Select All</button>
                                <span className="text-[#E4E3E0]">|</span>
                                <button onClick={deselectAllStyles} className="text-[9px] uppercase tracking-widest font-bold text-[#5A5A40] hover:text-[#4A4A30]">Deselect All</button>
                                <span className="text-[#E4E3E0]">|</span>
                                <button onClick={() => setShowStylesManager(true)} className="text-[9px] uppercase tracking-widest font-bold text-[#5A5A40] hover:text-[#4A4A30]">+ Add / Edit</button>
                              </div>
                              {adStyles.map((style) => (
                                <div key={style.id} className="space-y-1.5 p-3 rounded-xl border border-[#E4E3E0] bg-white">
                                  <div className="flex items-center gap-2">
                                    <input type="checkbox" id={`style-${style.id}`} checked={selectedStyles.has(style.id)} onChange={() => toggleStyle(style.id)} className="w-4 h-4 rounded border-[#E4E3E0] text-[#5A5A40] focus:ring-[#5A5A40]" />
                                    <label htmlFor={`style-${style.id}`} className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40] cursor-pointer flex-1">{style.name}</label>
                                  </div>
                                  {selectedStyles.has(style.id) && (
                                    <textarea value={customPrompts[style.id] ?? style.promptSuffix} onChange={(e) => setCustomPrompts((prev) => ({ ...prev, [style.id]: e.target.value }))} className="w-full mt-2 bg-[#F5F5F0] border-none rounded-lg p-3 text-[10px] leading-relaxed focus:ring-1 focus:ring-[#5A5A40] transition-all outline-none min-h-[60px] resize-none" placeholder="Customize prompt for this run…" />
                                  )}
                                </div>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>
                </div>

                {/* Results */}
                <div className="lg:col-span-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <AnimatePresence mode="popLayout">
                      {ads.length === 0 ? (
                        <div className="col-span-full h-[400px] border-2 border-dashed border-[#E4E3E0] rounded-3xl flex flex-col items-center justify-center text-[#8E9299] gap-4">
                          <ImageIcon size={48} strokeWidth={1} />
                          <p className="text-sm">Your generated ads will appear here.</p>
                        </div>
                      ) : (
                        ads.map((ad, index) => {
                          const v = ad.variants[ad.currentRatio];
                          return (
                            <motion.div key={ad.style.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.1 }} className="bg-white rounded-3xl overflow-hidden shadow-sm border border-[#E4E3E0] group">
                              <div className={cn('relative bg-[#F5F5F0] overflow-hidden transition-all duration-500', ad.currentRatio === '1:1' ? 'aspect-square' : ad.currentRatio === '9:16' ? 'aspect-[9/16]' : 'aspect-[4/5]')}>
                                {v?.loading ? (
                                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                                    <Loader2 className="animate-spin text-[#5A5A40]" size={32} />
                                    <p className="text-[10px] uppercase tracking-widest font-bold text-[#5A5A40]">{ad.style.name} ({ad.currentRatio}){v.progress ? ` · ${v.progress}%` : ''}</p>
                                  </div>
                                ) : v?.error ? (
                                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                                    <AlertCircle className="text-red-500" size={32} />
                                    <p className="text-xs text-red-500 font-medium">{v.error}</p>
                                  </div>
                                ) : v?.imageUrl ? (
                                  <img src={v.imageUrl} alt={ad.style.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                ) : (
                                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
                                    <ImageIcon className="text-[#8E9299]" size={32} />
                                    <p className="text-xs text-[#8E9299]">Adapt this ad to {ad.currentRatio}</p>
                                    <button onClick={() => handleResize(index, ad.currentRatio)} className="bg-[#5A5A40] text-white px-4 py-2 rounded-lg text-[10px] font-bold uppercase tracking-widest">Generate {ad.currentRatio}</button>
                                  </div>
                                )}
                                <div className="absolute top-4 left-4">
                                  <span className="bg-white/90 backdrop-blur-sm px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest border border-[#E4E3E0]">{ad.style.name}</span>
                                </div>
                              </div>
                              <div className="p-6 space-y-4">
                                <div className="space-y-1">
                                  <p className="text-sm font-medium leading-tight">{ad.style.description}</p>
                                  <div className="flex gap-2 pt-2">
                                    {(['1:1', '9:16', '4:5'] as AspectRatio[]).map((ratio) => (
                                      <button key={ratio} onClick={() => {
                                        if (!ad.variants[ratio]) { handleResize(index, ratio); }
                                        else { setAds((prev) => { const next = [...prev]; next[index].currentRatio = ratio; return next; }); }
                                      }} className={cn('px-2 py-1 rounded text-[10px] font-bold transition-all', ad.currentRatio === ratio ? 'bg-[#5A5A40] text-white' : 'bg-[#F5F5F0] text-[#5A5A40] hover:bg-[#E4E3E0]')}>{ratio}</button>
                                    ))}
                                  </div>
                                </div>
                                {v?.imageUrl && (
                                  <div className="flex items-center justify-between pt-2 border-t border-[#F5F5F0]">
                                    <div className="flex items-center gap-1 text-green-600 text-[10px] font-bold uppercase tracking-widest"><CheckCircle2 size={12} /><span>Ready</span></div>
                                    <button onClick={() => downloadAd(v.imageUrl, ad.style.name, ad.currentRatio)} className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#5A5A40] hover:text-[#4A4A30] transition-colors"><Download size={14} /><span>Download</span></button>
                                  </div>
                                )}
                              </div>
                            </motion.div>
                          );
                        })
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {showStylesManager && (
        <AdStylesManager
          styles={adStyles}
          isAdmin={isAdmin}
          onClose={() => setShowStylesManager(false)}
          onChanged={reloadStyles}
        />
      )}
    </ErrorBoundary>
  );
}
