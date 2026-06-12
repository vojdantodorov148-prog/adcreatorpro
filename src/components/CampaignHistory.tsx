import React, { useEffect, useState } from 'react';
import { collection, query, where, orderBy, onSnapshot, Timestamp, deleteDoc, doc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { motion, AnimatePresence } from 'motion/react';
import { History, Trash2, ExternalLink, Calendar, RefreshCw, ChevronRight } from 'lucide-react';
import { format } from 'date-fns';

interface Campaign {
  id: string;
  name: string;
  headline: string;
  language: string;
  createdAt: Timestamp;
  ads: { styleId: string; ratio: string; imageUrl: string }[];
  customPrompts: Record<string, string>;
}

interface CampaignHistoryProps {
  onSelectCampaign: (campaign: Campaign) => void;
}

export default function CampaignHistory({ onSelectCampaign }: CampaignHistoryProps) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!auth.currentUser) return;

    const q = query(
      collection(db, 'campaigns'),
      where('userId', '==', auth.currentUser.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const campaignList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Campaign[];
      setCampaigns(campaignList);
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'campaigns');
    });

    return () => unsubscribe();
  }, []);

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this campaign?')) return;
    
    try {
      await deleteDoc(doc(db, 'campaigns', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `campaigns/${id}`);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <RefreshCw className="animate-spin text-[#5A5A40]" size={24} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-[#5A5A40] uppercase tracking-widest text-xs font-bold">
        <History size={16} />
        <span>Campaign History</span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <AnimatePresence mode="popLayout">
          {campaigns.length === 0 ? (
            <div className="col-span-full py-12 border-2 border-dashed border-[#E4E3E0] rounded-3xl flex flex-col items-center justify-center text-[#8E9299] gap-4">
              <History size={32} strokeWidth={1} />
              <p className="text-sm">No campaigns found yet.</p>
            </div>
          ) : (
            campaigns.map((campaign) => (
              <motion.div
                key={campaign.id}
                layout
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                onClick={() => onSelectCampaign(campaign)}
                className="bg-white p-6 rounded-2xl border border-[#E4E3E0] hover:border-[#5A5A40] transition-all cursor-pointer group relative"
              >
                <div className="flex justify-between items-start mb-4">
                  <div className="space-y-1">
                    <h3 className="font-bold text-sm truncate max-w-[180px]">{campaign.name}</h3>
                    <div className="flex items-center gap-1.5 text-[10px] text-[#8E9299]">
                      <Calendar size={12} />
                      <span>{format(campaign.createdAt.toDate(), 'MMM d, yyyy • HH:mm')}</span>
                    </div>
                  </div>
                  <button
                    onClick={(e) => handleDelete(e, campaign.id)}
                    className="p-2 text-[#8E9299] hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <div className="space-y-2">
                  <p className="text-[10px] text-[#5A5A40] font-medium line-clamp-1 italic">"{campaign.headline}"</p>
                  <div className="flex items-center justify-between pt-2 border-t border-[#F5F5F0]">
                    <span className="text-[9px] uppercase tracking-widest font-bold text-[#8E9299]">
                      {campaign.ads.length} Ads • {campaign.language}
                    </span>
                    <ChevronRight size={14} className="text-[#8E9299] group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              </motion.div>
            ))
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
