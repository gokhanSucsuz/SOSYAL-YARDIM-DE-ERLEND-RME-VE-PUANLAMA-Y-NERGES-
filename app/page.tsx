"use client";

export const dynamic = "force-dynamic";


import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { 
  getAllAssessments, getAssessmentsByPersonnel, Assessment, 
  saveAssessment, deleteAssessment, Meeting, getAllMeetings, 
  saveMeeting, deleteMeeting, isMeetingLocked, batchUpdateAssessments,
  fetchAllAssessments, batchAssignGroup
} from '@/lib/db';
import { 
  FileText, Plus, LogOut, Users, CheckCircle2, ShieldCheck, 
  Printer, Clock, BookOpen, Presentation, RotateCcw, 
  Lock, Unlock, RefreshCw, Edit3, Search, ArrowUpDown, ArrowUp, ArrowDown, 
  X, Filter, Check, CheckSquare, ListOrdered, Trash2, FileSpreadsheet, Download, Calendar, ArrowLeft, ArrowRight, Settings,
  Building2, Phone, MapPin, Hash, ChevronDown, ChevronUp, AlertCircle, UserCheck, Smartphone, Wallet, Banknote, Pencil, BarChart3, Home, Menu, Eye, EyeOff
} from 'lucide-react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';

import { LogoImage } from '@/components/logo-image';
import { useDialog } from '@/components/DialogProvider';
import { ManagerStatsView } from '@/components/manager-stats-view';
import { SidebarLayout } from '@/components/sidebar';
import { calculateNewSystemScore, isOldSystemRecord, isRejectedRecord } from '@/lib/scoring';

interface BatchModalState {
  isOpen: boolean;
  type: 'approve_all' | 'approve_selected' | 'revoke_all' | 'revoke_selected' | 'approve_group';
  title: string;
  description: string;
  targetItems: Assessment[];
  step: 'confirm' | 'processing' | 'done';
  progress: number;
  processedCount: number;
  totalCount: number;
}

type SortField = 'customOrder' | 'date' | 'applicantTc' | 'applicantName' | 'householdSize' | 'personnelName' | 'totalScore' | 'status' | 'decision' | 'managerGroup';
type SortOrder = 'asc' | 'desc';

export default function Dashboard() {
  const { showAlert, showConfirm } = useDialog();
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [isNavMenuOpen, setIsNavMenuOpen] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);

  // Grouping Modal State
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState('');

  // New & Edit Meeting Modal State
  const [newMeetingModalOpen, setNewMeetingModalOpen] = useState(false);
  const [newMeetingData, setNewMeetingData] = useState({ meetingNo: '', date: '', description: '', budgetTL: '' });
  const [hasInitializedMeeting, setHasInitializedMeeting] = useState(false);

  const [editMeetingModalOpen, setEditMeetingModalOpen] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<Meeting | null>(null);
  const [editMeetingData, setEditMeetingData] = useState({ meetingNo: '', date: '', description: '', budgetTL: '' });

  // Search & Filter States
  const [householdSearchQuery, setHouseholdSearchQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'approved'>('all');
  const [filterDecision, setFilterDecision] = useState<'all' | 'accepted' | 'rejected'>('all');
  const [filterMeetingId, setFilterMeetingId] = useState<string | null>(null);
  const [filterGroup, setFilterGroup] = useState<string>('all');
  const [showScores, setShowScores] = useState(true);

  
  // Sort States
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  // Multi-selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [printOnlySelected, setPrintOnlySelected] = useState<boolean>(false);
  const [printMode, setPrintMode] = useState<'summary' | 'detailed'>('summary');

  // Modal State for Batch Approval / Revocation
  const [batchModal, setBatchModal] = useState<BatchModalState>({
    isOpen: false,
    type: 'approve_all',
    title: '',
    description: '',
    targetItems: [],
    step: 'confirm',
    progress: 0,
    processedCount: 0,
    totalCount: 0,
  });

  const isMeetingActiveStrict = (m: Meeting) => {
    if (m.isClosed) return false;
    if (m.date) {
      const meetingDate = new Date(m.date);
      meetingDate.setHours(0, 0, 0, 0);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (meetingDate < today && !m.forceOpen) return false;
    }
    return true;
  };

  useEffect(() => {
    let cancelled = false;

    const initDashboard = async () => {
      let currentUser: any = null;
      try {
        const meRes = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' });
        if (meRes.ok) {
          const meData = await meRes.json();
          if (meData?.user && !meData.user.requires2FA && !meData.user.needsSetup) {
            currentUser = meData.user;
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
          }
        }
      } catch {
        // Çevrimdışıysa yerel önbellekten devam et
      }

      if (!currentUser) {
        const userStr = localStorage.getItem('currentUser');
        if (!userStr) {
          if (!cancelled) router.push('/login');
          return;
        }
        try {
          currentUser = JSON.parse(userStr);
        } catch {
          if (!cancelled) router.push('/login');
          return;
        }
      }

      if (cancelled) return;
      setUser(currentUser);

      try {
        const [loadedMeetings, usersRes] = await Promise.all([
          getAllMeetings(),
          fetch('/api/users')
        ]);
        setMeetings(loadedMeetings);

        // Gösterge panelinde her zaman varsayılan olarak aktif dosyanın içindeki kayıtlar görüntülensin
        const active = loadedMeetings.find(m => isMeetingActiveStrict(m));
        if (active) {
          setFilterMeetingId(active.id);
        } else {
          setFilterMeetingId(null);
        }
        setHasInitializedMeeting(true);

        let systemUsers = [];
        if (usersRes.ok) {
          systemUsers = await usersRes.json();
        }

        let allData: Assessment[] = [];
        if (currentUser.role === 'manager' || currentUser.role === 'superadmin') {
          allData = await fetchAllAssessments();
        } else {
          allData = await fetchAllAssessments(currentUser.id);
        }

        allData = allData.map(a => {
          if (a.personnelId) {
            const matchingUser = systemUsers.find((u: any) => u.id === a.personnelId);
            if (matchingUser && matchingUser.name) {
              a.personnelName = matchingUser.name;
            }
          }
          return a;
        });

        setAssessments(allData);
        setLastRefreshedAt(new Date());
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    
    initDashboard();
    return () => {
      cancelled = true;
    };
  }, [router]);

  // Otomatik Yenileme Polling (30 saniye)
  useEffect(() => {
    if (!user) return;
    const POLL_INTERVAL = 30000; // 30 saniye
    let lastKnownTotal = assessments.length;
    let lastKnownUpdatedAt: string | null = null;

    const poll = async () => {
      try {
        const params = (user.role === 'personnel') ? `?personnelId=${encodeURIComponent(user.id)}` : '';
        const res = await fetch(`/api/assessments/poll${params}`, { cache: 'no-store' });
        if (!res.ok) return;
        const { total, lastUpdatedAt } = await res.json();

        const hasChanged = total !== lastKnownTotal || lastUpdatedAt !== lastKnownUpdatedAt;
        if (hasChanged) {
          lastKnownTotal = total;
          lastKnownUpdatedAt = lastUpdatedAt;
          // Değişiklik tespit edildi — tam veriyi yenile
          const [loadedMeetings, allDataRaw, usersRes] = await Promise.all([
            getAllMeetings(),
            fetchAllAssessments(user.role === 'personnel' ? user.id : undefined),
            fetch('/api/users')
          ]);
          
          let systemUsers = [];
          if (usersRes.ok) {
            systemUsers = await usersRes.json();
          }

          const allData = allDataRaw.map(a => {
            if (a.personnelId) {
              const matchingUser = systemUsers.find((u: any) => u.id === a.personnelId);
              if (matchingUser && matchingUser.name) {
                a.personnelName = matchingUser.name;
              }
            }
            return a;
          });

          setMeetings(loadedMeetings);
          setAssessments(allData);
          setLastRefreshedAt(new Date());
        }
      } catch {
        // Ağ hatası durumunda sessizce devam et
      }
    };

    const timer = setInterval(poll, POLL_INTERVAL);
    return () => clearInterval(timer);
  }, [user, assessments.length]);

  // Household search logic
  const householdSearchResults = useMemo(() => {
    if (!householdSearchQuery.trim()) return [];
    const q = householdSearchQuery.toLowerCase().trim();
    
    const map = new Map<string, {
      key: string;
      applicantName: string;
      applicantTc: string;
      householdNo: string;
      phoneNumber: string;
      applicantAddress: string;
      assessments: Assessment[];
    }>();

    assessments.forEach(item => {
      const tcMatch = (item.applicantTc || '').toLowerCase().includes(q);
      const nameMatch = (item.applicantName || '').toLowerCase().includes(q);
      const noMatch = (item.householdNo || '').toLowerCase().includes(q);

      if (tcMatch || nameMatch || noMatch) {
        const key = (item.applicantTc && item.applicantTc.length === 11) 
          ? item.applicantTc 
          : (item.householdNo || item.applicantName);

        if (!map.has(key)) {
          map.set(key, {
            key,
            applicantName: item.applicantName,
            applicantTc: item.applicantTc || '-',
            householdNo: item.householdNo || '-',
            phoneNumber: item.phoneNumber || '-',
            applicantAddress: item.applicantAddress || '-',
            assessments: [],
          });
        }
        map.get(key)!.assessments.push(item);
      }
    });

    return Array.from(map.values());
  }, [householdSearchQuery, assessments]);

  // Toplantı Bazlı Bütçe ve İstatistik Hesaplamaları
  const meetingStatsMap = useMemo(() => {
    const map = new Map<string, {
      totalCount: number;
      pendingCount: number;
      approvedCount: number;
      plannedAidTL: number;
      approvedAidTL: number;
      rejectedCount: number;
    }>();

    meetings.forEach(m => {
      const mAssessments = assessments.filter(a => a.meetingId === m.id);
      let plannedAidTL = 0;
      let approvedAidTL = 0;
      let pendingCount = 0;
      let approvedCount = 0;
      let rejectedCount = 0;

      mAssessments.forEach(a => {
        const aidAmount = a.result?.assistance?.amount || 0;
        if (a.result?.isRejected) {
          rejectedCount++;
        } else {
          plannedAidTL += aidAmount;
          if (a.status === 'approved') {
            approvedCount++;
            approvedAidTL += aidAmount;
          } else {
            pendingCount++;
          }
        }
      });

      map.set(m.id, {
        totalCount: mAssessments.length,
        pendingCount,
        approvedCount,
        plannedAidTL,
        approvedAidTL,
        rejectedCount,
      });
    });

    return map;
  }, [meetings, assessments]);

  // Genel Bütçe ve Yardım Özeti (Müdür Paneli için)
  const globalBudgetStats = useMemo(() => {
    let totalBudgetTL = 0;
    let totalPlannedAidTL = 0;
    let totalApprovedAidTL = 0;

    meetings.forEach(m => {
      totalBudgetTL += (m.budgetTL || 0);
    });

    assessments.forEach(a => {
      if (!a.result?.isRejected) {
        const aidAmount = a.result?.assistance?.amount || 0;
        totalPlannedAidTL += aidAmount;
        if (a.status === 'approved') {
          totalApprovedAidTL += aidAmount;
        }
      }
    });

    const isGlobalExceeded = totalBudgetTL > 0 && totalPlannedAidTL > totalBudgetTL;
    const globalExcessTL = isGlobalExceeded ? totalPlannedAidTL - totalBudgetTL : 0;

    return {
      totalBudgetTL,
      totalPlannedAidTL,
      totalApprovedAidTL,
      remainingBudgetTL: totalBudgetTL - totalPlannedAidTL,
      isGlobalExceeded,
      globalExcessTL,
    };
  }, [meetings, assessments]);

  const personnelPendingStats = useMemo(() => {
    if ((user?.role !== 'manager' && user?.role !== 'superadmin') || !filterMeetingId) return null;
    const stats: Record<string, { pending: number; approved: number; total: number }> = {};
    
    assessments.forEach(a => {
      if (a.meetingId === filterMeetingId) {
        if (!stats[a.personnelName]) {
          stats[a.personnelName] = { pending: 0, approved: 0, total: 0 };
        }
        stats[a.personnelName].total++;
        if (a.status === 'approved') stats[a.personnelName].approved++;
        else stats[a.personnelName].pending++;
      }
    });

    return stats;
  }, [assessments, filterMeetingId, user?.role]);

  if (!user || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
        <div className="text-slate-500 dark:text-slate-400 font-medium animate-pulse flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center">
            <RefreshCw className="animate-spin text-white" size={20} />
          </div>
          <span className="text-sm font-bold">Yükleniyor...</span>
        </div>
      </div>
    );
  }

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch (e) {}
    localStorage.removeItem('currentUser');
    
    router.push('/gate');
  };

  const handleStartNewAssessment = async () => {
    const activeMeeting = meetings.find(m => isMeetingActiveStrict(m));
    if (activeMeeting) {
      router.push(`/assessment/new?meetingId=${activeMeeting.id}`);
    } else {
      if (isManager) {
        const createNow = await showConfirm(
          'Sistemde şu anda açık veya aktif bir toplantı dosyası bulunmuyor. Yeni bir inceleme başlatabilmek için önce bir toplantı oluşturmalısınız. Şimdi oluşturmak ister misiniz?'
        );
        if (createNow) {
          setNewMeetingModalOpen(true);
        }
      } else {
        await showAlert(
          'Sistemde şu anda açık veya aktif bir toplantı bulunmamaktadır. Lütfen yöneticinizin yeni bir toplantı açmasını bekleyiniz.',
          'warning'
        );
      }
    }
  };

  const reloadAssessments = async () => {
    try {
      let allData: Assessment[] = [];
      if (user.role === 'manager' || user.role === 'superadmin') {
        allData = await fetchAllAssessments();
      } else {
        allData = await fetchAllAssessments(user.id);
      }

      const usersRes = await fetch('/api/users');
      let systemUsers = [];
      if (usersRes.ok) {
        systemUsers = await usersRes.json();
      }

      allData = allData.map(a => {
        if (a.personnelId) {
          const matchingUser = systemUsers.find((u: any) => u.id === a.personnelId);
          if (matchingUser && matchingUser.name) {
            a.personnelName = matchingUser.name;
          }
        }
        return a;
      });

      setAssessments(allData);
      setLastRefreshedAt(new Date());
    } catch (error) {
      console.error(error);
    }
  };

  const handleToggleMeetingStatus = async (meeting: Meeting, e: React.MouseEvent) => {
    e.stopPropagation();
    const today = new Date();
    today.setHours(0,0,0,0);
    const mDate = new Date(meeting.date);
    mDate.setHours(0,0,0,0);

    const isCurrentlyLocked = meeting.isClosed || (mDate < today && !meeting.forceOpen);

    const actionText = isCurrentlyLocked ? 'DÜZENLEMEYE AÇMAK' : 'SONLANDIRMAK';
    const confirmMsg = isCurrentlyLocked
      ? `"${meeting.meetingNo}" numaralı toplantıyı DÜZENLEMEYE AÇMAK istediğinizden emin misiniz?\n\nToplantı düzenlemeye açıldığında personel yeni kayıt ekleyebilir ve düzenleme yapabilir.`
      : `"${meeting.meetingNo}" numaralı toplantıyı SONLANDIRMAK istediğinizden emin misiniz?\n\nToplantı sonlandırıldığında personel bu toplantıya ait kayıtları değiştiremez.`;

    if (!(await showConfirm(confirmMsg))) return;

    try {
      const updatedMeeting: Meeting = {
        ...meeting,
        isClosed: isCurrentlyLocked ? false : true,
        forceOpen: isCurrentlyLocked ? true : false,
      };
      await saveMeeting(updatedMeeting);
      setMeetings(prev => prev.map(m => m.id === meeting.id ? updatedMeeting : m));
    } catch (err) {
      await showAlert('Toplantı kilit durumu güncellenirken bir hata oluştu.', 'warning');
    }
  };

  const handleOpenEditMeeting = (m: Meeting, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingMeeting(m);
    setEditMeetingData({
      meetingNo: m.meetingNo || '',
      date: m.date || '',
      description: m.description || '',
      budgetTL: m.budgetTL !== undefined && m.budgetTL !== null ? m.budgetTL.toString() : '',
    });
    setEditMeetingModalOpen(true);
  };

  const handleSaveEditMeeting = async () => {
    if (!editingMeeting) return;
    if (!editMeetingData.meetingNo || !editMeetingData.date) {
      await showAlert('Lütfen toplantı dosya numarası ve tarihini giriniz.', 'warning');
      return;
    }

    // Client-side duplicate meetingNo check
    const duplicateExists = meetings.some(
      m => m.meetingNo === editMeetingData.meetingNo && m.id !== editingMeeting.id
    );
    if (duplicateExists) {
      await showAlert(`"${editMeetingData.meetingNo}" isimli bir toplantı dosyası zaten mevcut. Lütfen farklı bir dosya numarası giriniz.`, 'warning');
      return;
    }

    const updated: Meeting = {
      ...editingMeeting,
      meetingNo: editMeetingData.meetingNo,
      date: editMeetingData.date,
      description: editMeetingData.description,
      budgetTL: editMeetingData.budgetTL ? Number(editMeetingData.budgetTL) : 0,
    };

    try {
      await saveMeeting(updated);
      const allM = await getAllMeetings();
      setMeetings(allM);
      setEditMeetingModalOpen(false);
      setEditingMeeting(null);
    } catch (err: any) {
      await showAlert(err?.message || 'Toplantı güncellenirken hata oluştu.', 'warning');
    }
  };

  const handleDeleteMeeting = async (meeting: Meeting, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (user?.role !== 'superadmin') {
      await showAlert('Toplantı dosyasını silme yetkisi yalnızca Süper Admin\'e aittir.', 'warning');
      return;
    }

    const mAssessments = assessments.filter(a => a.meetingId === meeting.id);
    const warningText = mAssessments.length > 0 
      ? `\n\n⚠️ DİKKAT: Bu toplantıya ait ${mAssessments.length} adet sosyal inceleme kaydı bulunmaktadır. Toplantı silinirse bu kayıtlar toplantısız kalacaktır.`
      : '';

    if (!(await showConfirm(
      `"${meeting.meetingNo}" numaralı toplantı dosyasını kalıcı olarak SİLMEK istediğinizden emin misiniz?${warningText}\n\nBu işlem geri alınamaz!`
    ))) return;

    try {
      await deleteMeeting(meeting.id);
      const allM = await getAllMeetings();
      setMeetings(allM);
      if (filterMeetingId === meeting.id) {
        setFilterMeetingId(null);
      }
      await showAlert(`"${meeting.meetingNo}" toplantı dosyası başarıyla silindi.`, 'success');
    } catch (err: any) {
      await showAlert(err?.message || 'Toplantı dosyası silinirken bir hata oluştu.', 'warning');
    }
  };

  const total = assessments.length;
  const pendingList = assessments.filter(a => a.status !== 'approved');
  const pendingCount = pendingList.length;
  const approvedList = assessments.filter(a => a.status === 'approved');
  const approvedCount = approvedList.length;

    // Search & Filter & Sort Pipeline
  const filteredAndSortedAssessments = assessments
    .filter(item => {
      // Status Filter
      if (filterStatus === 'pending' && item.status === 'approved') return false;
      if (filterStatus === 'approved' && item.status !== 'approved') return false;

      // Decision Filter
      if (filterDecision === 'accepted' && item.result.isRejected) return false;
      if (filterDecision === 'rejected' && !item.result.isRejected) return false;

      // Meeting Filter
      if (filterMeetingId && filterMeetingId !== 'all' && item.meetingId !== filterMeetingId) return false;

      // Group Filter
      if (filterGroup && filterGroup !== 'all' && (item.managerGroup || 'Gruplandırılmamış') !== filterGroup) return false;

      // Search Query Filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const name = (item.applicantName || '').toLowerCase();
        const tc = (item.applicantTc || '').toLowerCase();
        const address = (item.applicantAddress || '').toLowerCase();
        const phone = (item.phoneNumber || '').toLowerCase();
        const personnel = (item.personnelName || '').toLowerCase();
        const decisionText = item.result.isRejected 
          ? 'reddedildi red kapsam dışı' 
          : (item.result.assistance?.text || '').toLowerCase();

        const isMatch = name.includes(q) || tc.includes(q) || address.includes(q) || phone.includes(q) || personnel.includes(q) || decisionText.includes(q);
        if (!isMatch) return false;
      }

      return true;
    })
    .sort((a, b) => {
      let aVal: any;
      let bVal: any;

      switch (sortField) {
        case 'customOrder':
          aVal = a.customOrder !== undefined && a.customOrder !== null ? a.customOrder : 999999;
          bVal = b.customOrder !== undefined && b.customOrder !== null ? b.customOrder : 999999;
          break;
        case 'date':
          aVal = new Date(a.date).getTime();
          bVal = new Date(b.date).getTime();
          break;
        case 'applicantTc':
          aVal = a.applicantTc || '';
          bVal = b.applicantTc || '';
          break;
        case 'applicantName':
          aVal = (a.applicantName || '').toLowerCase();
          bVal = (b.applicantName || '').toLowerCase();
          break;
        case 'householdSize':
          aVal = a.householdSize || 0;
          bVal = b.householdSize || 0;
          break;
        case 'personnelName':
          aVal = (a.personnelName || '').toLowerCase();
          bVal = (b.personnelName || '').toLowerCase();
          break;
        case 'managerGroup':
          aVal = (a.managerGroup || 'Gruplandırılmamış').toLowerCase();
          bVal = (b.managerGroup || 'Gruplandırılmamış').toLowerCase();
          break;
        case 'totalScore':
          aVal = a.result.totalScore || 0;
          bVal = b.result.totalScore || 0;
          break;
        case 'status':
          aVal = a.status === 'approved' ? 1 : 0;
          bVal = b.status === 'approved' ? 1 : 0;
          break;
        case 'decision':
          aVal = a.result.isRejected ? 'RED' : (a.result.assistance?.text || '');
          bVal = b.result.isRejected ? 'RED' : (b.result.assistance?.text || '');
          break;
        default:
          aVal = new Date(a.date).getTime();
          bVal = new Date(b.date).getTime();
      }

      if (aVal < bVal) return sortOrder === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

  // Custom Order Handler Functions
  const handleUpdateCustomOrder = async (item: Assessment, newOrder: number | undefined) => {
    try {
      const updated: Assessment = {
        ...item,
        customOrder: newOrder,
      };
      await saveAssessment(updated);
      setAssessments(prev => prev.map(a => a.id === item.id ? updated : a));
    } catch (err) {
      console.error('Sıra numarası güncellenirken hata oluştu:', err);
    }
  };

  const handleAutoAssignCustomOrders = async () => {
    if (filteredAndSortedAssessments.length === 0) return;
    if (!(await showConfirm(`Ekranda listelenen ${filteredAndSortedAssessments.length} adet kayda 1'den başlayarak sırasıyla (1, 2, 3...) özel sıra numarası atansın mı?`))) return;

    try {
      const updatedMap = new Map<string, Assessment>();
      for (let i = 0; i < filteredAndSortedAssessments.length; i++) {
        const item = filteredAndSortedAssessments[i];
        const updatedItem: Assessment = {
          ...item,
          customOrder: i + 1,
        };
        await saveAssessment(updatedItem);
        updatedMap.set(item.id, updatedItem);
      }
      setAssessments(prev => prev.map(a => updatedMap.get(a.id) || a));
      setSortField('customOrder');
      setSortOrder('asc');
    } catch (err) {
      await showAlert('Sıra numaraları atanırken hata oluştu.', 'warning');
    }
  };

  const handleClearAllCustomOrders = async () => {
    if (!(await showConfirm('Tüm kayıtların özel sıra numaraları temizlenecektir. Emin misiniz?'))) return;
    try {
      const updatedList = assessments.map(a => ({ ...a, customOrder: undefined }));
      for (const item of updatedList) {
        await saveAssessment(item);
      }
      setAssessments(updatedList);
    } catch (err) {
      await showAlert('Sıra numaraları temizlenirken hata oluştu.', 'warning');
    }
  };

  const handleDeleteSingle = async (item: Assessment) => {
    if (item.status === 'approved') {
      await showAlert('Onaylanmış sosyal inceleme kayıtları silinemez.', 'warning');
      return;
    }

    const meeting = meetings.find(m => m.id === item.meetingId);
    const isSuperAdmin = user?.role === 'superadmin' || user?.role === 'super_admin';
    if (meeting && !isMeetingActiveStrict(meeting) && !isSuperAdmin) {
      await showAlert('Bu toplantı geçmişte kaldığı veya kapatıldığı için silme işlemi sadece Süper Admin tarafından yapılabilir.', 'warning');
      return;
    }

    if (!(await showConfirm(`"${item.applicantName}" isimli başvuru sahibine ait sosyal inceleme kaydını SILMEK istediğinizden emin misiniz?\n\nBu işlem kalıcıdır ve geri alınamaz!`))) {
      return;
    }

    try {
      await deleteAssessment(item.id);
      setAssessments(prev => prev.filter(a => a.id !== item.id));
      setSelectedIds(prev => prev.filter(id => id !== item.id));
    } catch (err) {
      console.error('Silme hatası:', err);
      await showAlert('Kayıt silinirken bir hata oluştu.', 'warning');
    }
  };

  // Sorting Helper
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown size={12} className="text-slate-400 group-hover:text-slate-600 dark:text-slate-400 transition-colors shrink-0" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp size={12} className="text-primary-600 font-black shrink-0" />
    ) : (
      <ArrowDown size={12} className="text-primary-600 font-black shrink-0" />
    );
  };

  // Multi-selection helper functions
  const toggleSelectAll = () => {
    if (selectedIds.length === filteredAndSortedAssessments.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredAndSortedAssessments.map(a => a.id));
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  // Open Modals
  const openApproveAllModal = async () => {
    const pendingWithWaitingScore = pendingList.filter(a => a.data?.b_ozelSebepPuanBekliyor);
    if (pendingWithWaitingScore.length > 0) {
      await showAlert(`Onay bekleyen ${pendingWithWaitingScore.length} adet kayıtta "Özel Sebep" puanı girilmesi bekleniyor. Lütfen önce bu kayıtların detaylarına giderek eksi veya artı puan değerlendirmesini yapınız.`, 'warning');
      return;
    }
    if (pendingCount === 0) {
      await showAlert('Onay bekleyen herhangi bir hane inceleme kaydı bulunmuyor.', 'warning');
      return;
    }
    setBatchModal({
      isOpen: true,
      type: 'approve_all',
      title: 'Tüm Onay Bekleyenleri Onayla',
      description: `Onay bekleyen toplam ${pendingCount} adet hane inceleme kaydı toplu olarak ONAYLANACAKTIR. İşlemi onaylıyor musunuz?`,
      targetItems: pendingList,
      step: 'confirm',
      progress: 0,
      processedCount: 0,
      totalCount: pendingCount,
    });
  };

  const openRevokeAllModal = async () => {
    if (approvedCount === 0) {
      await showAlert('Onaylanmış herhangi bir hane inceleme kaydı bulunmuyor.', 'warning');
      return;
    }
    setBatchModal({
      isOpen: true,
      type: 'revoke_all',
      title: 'Tüm Onayları Geri Al (Düzenlemeye Aç)',
      description: `Müdür tarafından onaylanmış toplam ${approvedCount} adet kaydın ONAYI KALDIRILACAKTIR. Kayıtlar tekrar inceleme ve düzenleme moduna alınacaktır. Emin misiniz?`,
      targetItems: approvedList,
      step: 'confirm',
      progress: 0,
      processedCount: 0,
      totalCount: approvedCount,
    });
  };

  const openApproveSelectedModal = async () => {
    const selectedPending = assessments.filter(a => selectedIds.includes(a.id) && a.status !== 'approved');
    const pendingWithWaitingScore = selectedPending.filter(a => a.data?.b_ozelSebepPuanBekliyor);
    if (pendingWithWaitingScore.length > 0) {
      await showAlert(`Seçilen kayıtlardan ${pendingWithWaitingScore.length} adedinde "Özel Sebep" puanı girilmesi bekleniyor. Lütfen önce bu kayıtların detaylarına giderek eksi veya artı puan değerlendirmesini yapınız.`, 'warning');
      return;
    }
    if (selectedPending.length === 0) {
      await showAlert('Seçilenler arasında onay bekleyen kayıt bulunmuyor.', 'warning');
      return;
    }
    setBatchModal({
      isOpen: true,
      type: 'approve_selected',
      title: 'Seçilen Kayıtları Onayla',
      description: `Seçmiş olduğunuz ${selectedPending.length} adet onay bekleyen hane inceleme kaydı ONAYLANACAKTIR. Onaylıyor musunuz?`,
      targetItems: selectedPending,
      step: 'confirm',
      progress: 0,
      processedCount: 0,
      totalCount: selectedPending.length,
    });
  };

  const openRevokeSelectedModal = async () => {
    const selectedApproved = assessments.filter(a => selectedIds.includes(a.id) && a.status === 'approved');
    if (selectedApproved.length === 0) {
      await showAlert('Seçilenler arasında onaylanmış kayıt bulunmuyor.', 'warning');
      return;
    }
    setBatchModal({
      isOpen: true,
      type: 'revoke_selected',
      title: 'Seçilen Kayıtların Onayını Geri Al',
      description: `Seçmiş olduğunuz ${selectedApproved.length} adet onaylı kaydın müdür ONAYI KALDIRILACAK ve tekrar düzenlemeye açılacaktır. Emin misiniz?`,
      targetItems: selectedApproved,
      step: 'confirm',
      progress: 0,
      processedCount: 0,
      totalCount: selectedApproved.length,
    });
  };

  // Execute Batch Process with Animated Progress
  const executeBatchAction = async () => {
    const totalItems = batchModal.targetItems.length;
    if (totalItems === 0) return;

    setBatchModal(prev => ({
      ...prev,
      step: 'processing',
      progress: 30,
      processedCount: 0,
    }));

    const isApprove = batchModal.type.startsWith('approve');
    const status = isApprove ? 'approved' : 'pending';
    const targetIds = batchModal.targetItems.map(i => i.id);

    try {
      // Call transaction-safe API
      await batchUpdateAssessments(targetIds, status);
      
      setBatchModal(prev => ({
        ...prev,
        processedCount: totalItems,
        progress: 100,
      }));

      // Reload assessments after updates
      await reloadAssessments();

      // Mark completion
      setBatchModal(prev => ({
        ...prev,
        step: 'done',
        progress: 100,
      }));
    } catch (err) {
      console.error(err);
      await showAlert('Toplu işlem sırasında hata oluştu. İşlem geri alındı.', 'warning');
      setBatchModal(prev => ({ ...prev, step: 'confirm' }));
    }
  };

  const handleAssignGroup = async () => {
    if (selectedIds.length === 0) {
      await showAlert('Lütfen gruba atamak istediğiniz kayıtları seçiniz.', 'warning');
      return;
    }
    
    try {
      await batchAssignGroup(selectedIds, groupNameInput.trim());
      await reloadAssessments();
      setGroupModalOpen(false);
      setGroupNameInput('');
      setSelectedIds([]);
    } catch (err) {
      console.error(err);
      await showAlert('Kayıtlar gruba atanırken bir hata oluştu.', 'warning');
    }
  };

  // Quick Single Item Action
  const handleSingleApprove = async (item: Assessment) => {
    if (item.data?.b_ozelSebepPuanBekliyor) {
      await showAlert(`"${item.applicantName}" için Özel Sebep puanı girilmesi bekleniyor! Lütfen inceleme detayına giderek eksi veya artı puan değerlendirmesini yapınız.`, 'warning');
      return;
    }
    const meeting = meetings.find(m => m.id === item.meetingId);
    if (meeting && meeting.budgetTL && meeting.budgetTL > 0) {
      const stats = meetingStatsMap.get(meeting.id);
      const currentPlanned = stats?.plannedAidTL || 0;
      const mBudget = meeting.budgetTL;
      if (currentPlanned > mBudget) {
        const confirmExceeded = await showConfirm(
          `🚨 BÜTÇE AŞIMI UYARISI:\n\nBu toplantı için ayrılan Vakıf bütçesi (${mBudget.toLocaleString('tr-TR')} ₺) aşılmaktadır. Toplam yapılacak yardım (${currentPlanned.toLocaleString('tr-TR')} ₺) bütçeyi ${(currentPlanned - mBudget).toLocaleString('tr-TR')} ₺ geçmektedir.\n\nYine de "${item.applicantName}" isimli kaydı onaylamak istediğinizden emin misiniz?`
        );
        if (!confirmExceeded) return;
      } else {
        if (!(await showConfirm(`${item.applicantName} isimli başvuru sahibinin inceleme kaydını onaylamak istediğinizden emin misiniz?`))) return;
      }
    } else {
      if (!(await showConfirm(`${item.applicantName} isimli başvuru sahibinin inceleme kaydını onaylamak istediğinizden emin misiniz?`))) return;
    }

    try {
      const updated: Assessment = {
        ...item,
        status: 'approved',
        managerName: user?.name || 'Vakıf Müdürü',
      };
      await saveAssessment(updated);
      await reloadAssessments();
    } catch (err) {
      await showAlert('Onaylama sırasında bir hata oluştu.', 'warning');
    }
  };

  const handleSingleRevoke = async (item: Assessment) => {
    if (!(await showConfirm(`${item.applicantName} isimli başvuru sahibinin onayını kaldırmak istediğinizden emin misiniz? Kayıt tekrar düzenlemeye açılacaktır.`))) return;
    try {
      const updated: Assessment = {
        ...item,
        status: 'pending',
        managerName: undefined,
      };
      await saveAssessment(updated);
      await reloadAssessments();
    } catch (err) {
      await showAlert('Onay kaldırma sırasında bir hata oluştu.', 'warning');
    }
  };

  const getIncomeText = (val: number) => {
    if (val === 20 || val === 40) return "Kişi başına gelir muhtaçlık sınırının %25 altında (+20 Pn)";
    if (val === 15 || val === 35) return "Muhtaçlık sınırının %25 – 50 arasında (+15 Pn)";
    if (val === 10 || val === 25) return "Muhtaçlık sınırının %50 – 75 arasında (+10 Pn)";
    if (val === 5) return "Muhtaçlık sınırının %75 – 100 arasında (+5 Pn)";
    return "Muhtaçlık sınırı üzerinde (0 Pn)";
  };

  const getDisadvantagesList = (state: any) => {
    if (!state) return [];
    const list = [];
    if (state.b_cokluOzelDurumluBirey) list.push('Çoklu özel durumlu birey (+4 Pn)');
    if (state.b_agirEngelli) list.push('Ağır engelli (%70+) (+12 Pn)');
    if (state.b_engelli) list.push('Engelli (%40-69) (+8 Pn)');
    if (state.b_dusukEngelli) list.push('Düşük Oranlı Engelli (%20-39) (+3 Pn)');
    if (state.b_evdeBakim) list.push('Evde bakım hastası (+8 Pn)');
    if (state.b_kanser) list.push('Kanser tedavisi gören (+8 Pn)');
    if (state.b_kronik) list.push('Kronik hastalık (+5 Pn)');
    if (state.b_yasliYalniz) list.push('65 yaş üstü yalnız yaşayan (+6 Pn)');
    if (state.b_sehitYakini) list.push('Şehit yakını (+6 Pn)');
    if (state.b_gazi) list.push('Gazi (+6 Pn)');
    if (state.b_yetim) list.push('Yetim / Öksüz çocuk (+4 Pn)');
    if (state.b_koruyucuAile) list.push('Koruyucu aile (+4 Pn)');
    if (state.b_yabanciUyruklu) list.push('Yabancı uyruklu / Göçmen (+2 Pn)');
    if (state.b_ozelSebepPuanBekliyor) {
      const reasonText = state.b_ozelSebepMetin ? `: ${state.b_ozelSebepMetin}` : '';
      list.push(`Özel Sebep${reasonText} (⚠ Müdür Onayı Bekleniyor)`);
    } else if (state.b_ozelSebepPuan && Number(state.b_ozelSebepPuan) !== 0) {
      const reasonText = state.b_ozelSebepMetin ? `: ${state.b_ozelSebepMetin}` : '';
      const sign = Number(state.b_ozelSebepPuan) > 0 ? '+' : '';
      list.push(`Özel Sebep${reasonText} (${sign}${state.b_ozelSebepPuan} Pn)`);
    }
    return list;
  };

  const getEducationList = (state: any) => {
    if (!state) return [];
    const list = [];
    if (state.c_0_6yas > 0) list.push(`0-6 Yaş (Bakım): ${state.c_0_6yas} çck (+${state.c_0_6yas * 2} Pn)`);
    if (state.c_ilkokul > 0) list.push(`İlkokul: ${state.c_ilkokul} öğr (+${state.c_ilkokul * 2} Pn)`);
    if (state.c_ortaokul > 0) list.push(`Ortaokul: ${state.c_ortaokul} öğr (+${state.c_ortaokul * 2} Pn)`);
    if (state.c_lise > 0) list.push(`Lise: ${state.c_lise} öğr (+${state.c_lise * 3} Pn)`);
    if (state.c_meslekiEgitim > 0) list.push(`Mesleki Eğt: ${state.c_meslekiEgitim} öğr (+${state.c_meslekiEgitim * 3} Pn)`);
    if (state.c_acikLise > 0) list.push(`Açık Lise: ${state.c_acikLise} öğr (+${state.c_acikLise * 2} Pn)`);
    if (state.c_uni > 0) list.push(`Üniversite: ${state.c_uni} öğr (+${state.c_uni * 4} Pn)`);
    return list;
  };

  const getHousingList = (state: any) => {
    if (!state) return [];
    const list = [];
    if (state.d_evsiz) list.push("Evsiz / Barınaksız (+8 Pn)");
    if (state.d_afetzede) list.push("Afetzede (+8 Pn)");
    if (state.d_agirHasarli) list.push("Konut ağır hasarlı (+6 Pn)");
    if (state.d_sagliksiz) list.push("Sağlıksız konut (+4 Pn)");
    if (state.d_dereYatagi) list.push("Bodrum kat / Dere yatağı (+4 Pn)");
    if (state.d_kiraci) list.push("Kiracı (+3 Pn)");
    if (state.d_tahliyeBaskisi) list.push("Tahliye / İcra baskısı (+3 Pn)");
    if (state.d_isinmaProblem) list.push("Isınma problemi (+2 Pn)");
    if (state.d_gecekondu) list.push("Gecekondu / Hisseli (+2 Pn)");
    if (state.d_asansorsuzYuksek) list.push("Asansörsüz yüksek kat (+2 Pn)");
    if (state.d_tuvaletBanyoYetersiz) list.push("Banyo/WC yetersiz (+2 Pn)");
    return list;
  };

  const getFragilityList = (state: any) => {
    if (!state) return [];
    const list = [];
    if (state.e_siddetMagduru) list.push('Şiddet mağduru (+5 Pn)');
    if (state.e_kadinReis) list.push('Kadın hane reisi (+4 Pn)');
    if (state.e_esiCezaevinde) list.push('Eşi cezaevinde (+4 Pn)');
    if (state.e_afetGelirKaybi) list.push('Afet gelir kaybı (+4 Pn)');
    if (state.e_maddeBagimliligi) list.push('Madde bağımlılığı (+4 Pn)');
    if (state.e_sosyalGuvencesiz) list.push('Sosyal güvencesiz (+4 Pn)');
    if (state.e_acilHastalik) list.push('Acil hastalık durumu (+4 Pn)');
    if (state.e_icraBorcBaskisi) list.push('Borç/icra baskısı (+3 Pn)');
    if (state.e_gebelikBebek) list.push('Bakıma muhtaç bebek/gebelik (+3 Pn)');
    if (state.e_bosanmis) list.push('Boşanmış (+2 Pn)');
    if (state.e_dul) list.push('Dul (+2 Pn)');
    if (state.e_hukumluYakin) list.push('Eski hükümlü (+2 Pn)');
    // OECD 4 kademeli hane büyüklüğü skalası
    const hhSize = state.householdSize || 1;
    if (hhSize >= 7) list.push(`Hane Nüfusu ${hhSize} kişi (+4 Pn)`);
    else if (hhSize >= 5) list.push(`Hane Nüfusu ${hhSize} kişi (+3 Pn)`);
    else if (hhSize >= 3) list.push(`Hane Nüfusu ${hhSize} kişi (+2 Pn)`);
    else list.push(`Hane Nüfusu ${hhSize} kişi (+1 Pn)`);
    // Ceza puanları
    if (state.a_aracSahibi) list.push('Araç Tescil Tespit (−15 Pn)');
    if (state.a_birdenFazlaTasinmaz) list.push('Birden Fazla Taşınmaz (−20 Pn)');
    if (state.a_aktifSgkPrim) list.push('Aktif SGK Prim (−5 Pn)');
    if (state.a_son3AyYardimAldi && (state.a_son3AyYardimKisi || 0) > 0) {
      list.push(`Son 3 Ay Mükerrer Yardım: ${state.a_son3AyYardimKisi} kişi (−${state.a_son3AyYardimKisi * 5} Pn)`);
    }
    return list;
  };

  const getAppliancesText = (state: any) => {
    if (!state) return 'Eşya bilgisi girilmedi';
    const items = [
      { name: 'Buzdolabı', val: state.appliance_buzdolabi },
      { name: 'Çamaşır M.', val: state.appliance_camasir },
      { name: 'Fırın', val: state.appliance_firin },
      { name: 'Bulaşık M. (Konfor)', val: state.appliance_bulasik },
      { name: 'TV', val: state.appliance_tv },
      { name: 'Telefon', val: state.appliance_telefon },
      { name: 'Klima/Isıtıcı', val: state.appliance_klima },
    ];
    return items.map(i => `${i.name}: ${i.val === 'yok' ? 'YOK' : (i.val === 'eski' ? 'ESKİ' : 'TAM')}`).join(' • ');
  };

  const handlePrintCurrentList = () => {
    setPrintMode('summary');
    setPrintOnlySelected(false);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handlePrintSelectedList = async () => {
    if (selectedIds.length === 0) {
      await showAlert('Lütfen liste çıktısını almak istediğiniz kayıtları listeden seçiniz.', 'warning');
      return;
    }
    setPrintMode('summary');
    setPrintOnlySelected(true);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handlePrintSelectedDetailed = async () => {
    if (selectedIds.length === 0) {
      await showAlert('Lütfen tek sayfalık ayrıntılı raporunu almak istediğiniz kayıtları listeden seçiniz.', 'warning');
      return;
    }
    setPrintMode('detailed');
    setPrintOnlySelected(true);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handlePrintSingleDetailed = (item: Assessment) => {
    setSelectedIds([item.id]);
    setPrintMode('detailed');
    setPrintOnlySelected(true);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handlePrintApprovedList = () => {
    setPrintMode('summary');
    setPrintOnlySelected(false);
    setFilterStatus('approved');
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handleExportExcel = async (exportOnlySelected: boolean | Assessment[] = false) => {
    const targetRecords = Array.isArray(exportOnlySelected)
      ? exportOnlySelected
      : exportOnlySelected
      ? filteredAndSortedAssessments.filter(a => selectedIds.includes(a.id))
      : filteredAndSortedAssessments;

    if (!targetRecords || targetRecords.length === 0) {
      await showAlert('Dışa aktarılacak hane sosyal inceleme kaydı bulunamadı.', 'warning');
      return;
    }

    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Sosyal Yardım ve İnceleme Sistemi';
      workbook.lastModifiedBy = user?.name || 'Sistem Görevlisi';
      workbook.created = new Date();

      const worksheet = workbook.addWorksheet('Hane Kayıtları', {
        pageSetup: { paperSize: 9, orientation: 'landscape' },
      });

      // Title
      worksheet.mergeCells('A1', 'M1');
      const titleCell = worksheet.getCell('A1');
      titleCell.value = 'T.C. SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI HANE SOSYAL İNCELEME KADROSU LİSTESİ';
      titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E3A8A' },
      };
      titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
      worksheet.getRow(1).height = 30;

      // Meta info
      worksheet.mergeCells('A2', 'M2');
      const metaCell = worksheet.getCell('A2');
      metaCell.value = `Rapor Tarihi: ${new Date().toLocaleDateString('tr-TR')} ${new Date().toLocaleTimeString('tr-TR')} | Kayıt Sayısı: ${targetRecords.length} | Oluşturan: ${user?.name || 'Sistem Görevlisi'}`;
      metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
      metaCell.alignment = { horizontal: 'left', vertical: 'middle' };
      worksheet.getRow(2).height = 20;

      worksheet.getRow(3).height = 8;

      // Table Headers
      const headers = [
        'SIRA NO',
        'ZİYARET TARİHİ',
        'T.C. KİMLİK NO',
        'BAŞVURU SAHİBİ ADI SOYADI',
        'TELEFON NO',
        'HANE KİŞİ',
        'İKAMET ADRESİ',
        'HANE REF NO',
        'GÖREVLİ İNCELEYEN',
        'TOPLAM PUAN',
        'DEĞERLENDİRME KARARI',
        'YARDIM MİKTARI (TL)',
        'ONAY DURUMU',
        'ONAYLAYAN MÜDÜR'
      ];

      const headerRow = worksheet.getRow(4);
      headerRow.values = headers;
      headerRow.height = 26;

      headerRow.eachCell((cell) => {
        cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF334155' },
        };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FF94A3B8' } },
          left: { style: 'thin', color: { argb: 'FF94A3B8' } },
          bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
          right: { style: 'thin', color: { argb: 'FF94A3B8' } },
        };
      });

      // Group Records
      const groupedRecords = new Map<string, Assessment[]>();
      targetRecords.forEach(item => {
        const g = item.managerGroup || 'Gruplandırılmamış';
        if (!groupedRecords.has(g)) groupedRecords.set(g, []);
        groupedRecords.get(g)!.push(item);
      });
      const sortedGroups = Array.from(groupedRecords.keys()).sort((a, b) => {
        if (a === 'Gruplandırılmamış') return 1;
        if (b === 'Gruplandırılmamış') return -1;
        return String(a).localeCompare(String(b));
      });

      let currentRowNum = 5;

      sortedGroups.forEach(groupName => {
        const items = groupedRecords.get(groupName)!;
        
        // Add Group Header Row
        worksheet.mergeCells(`A${currentRowNum}:N${currentRowNum}`);
        const groupHeaderCell = worksheet.getCell(`A${currentRowNum}`);
        groupHeaderCell.value = `${groupName.toUpperCase()} (${items.length} Kayıt)`;
        groupHeaderCell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF1E293B' } };
        groupHeaderCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        groupHeaderCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
        worksheet.getRow(currentRowNum).height = 24;
        currentRowNum++;

        // Add Items
        items.forEach((item, idx) => {
          const row = worksheet.getRow(currentRowNum);

          const totalScore = item.result?.totalScore ?? 0;
          const isEffectivelyRejected = item.result ? isRejectedRecord(item.result) : false;
          const isAccepted = !isEffectivelyRejected;
          const isApproved = item.status === 'approved';
          const sequenceNo = item.customOrder !== undefined && item.customOrder !== null ? item.customOrder : idx + 1;

          row.values = [
            sequenceNo,
            new Date(item.date).toLocaleDateString('tr-TR'),
            item.applicantTc || '-',
            item.applicantName,
            item.phoneNumber || '-',
            `${item.householdSize} kişi`,
            item.applicantAddress || '-',
            item.householdNo || '-',
            item.personnelName,
            item.result?.totalScore ?? 0,
            isAccepted ? 'KAPSAM İÇİ (KABUL)' : 'KAPSAM DIŞI (RED)',
            isAccepted ? (item.result?.assistance?.amount ? `${item.result.assistance.amount} TL` : '0 TL') : '-',
            isApproved ? 'ONAYLANDI' : 'ONAY BEKLİYOR',
            item.managerName || '-'
          ];

          row.height = 22;

          row.eachCell((cell, colNum) => {
            cell.font = { name: 'Calibri', size: 10 };
            cell.alignment = {
              vertical: 'middle',
              horizontal: (colNum === 4 || colNum === 7) ? 'left' : 'center',
              wrapText: colNum === 7,
            };

            const bgColor = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: bgColor },
            };

            cell.border = {
              top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
              right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            };

            if (colNum === 1) {
              cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF4338CA' } };
            }
            if (colNum === 4) {
              cell.font = { name: 'Calibri', size: 10, bold: true };
            }
            if (colNum === 10) {
              cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: isEffectivelyRejected ? 'FFB91C1C' : 'FF000000' } };
            }
            if (colNum === 11) {
              cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: isAccepted ? 'FF15803D' : 'FFB91C1C' } };
            }
            if (colNum === 12) {
              cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: isApproved ? 'FF047857' : 'FFD97706' } };
            }
          });

          currentRowNum++;
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      link.download = `Hane_Kayitlari_${exportOnlySelected ? 'Secilenler_' : ''}${dateStr}.xlsx`;
      document.body.appendChild(link);
      link.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(link);
    } catch (err) {
      console.error('Excel indirilirken hata oluştu:', err);
      await showAlert('Excel dosyası oluşturulurken bir hata oluştu.', 'warning');
    }
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setFilterStatus('all');
    setFilterDecision('all');
    setFilterGroup('all');
    setSortField('date');
    setSortOrder('desc');
  };

  const selectedPendingCount = assessments.filter(a => selectedIds.includes(a.id) && a.status !== 'approved').length;
  const selectedApprovedCount = assessments.filter(a => selectedIds.includes(a.id) && a.status === 'approved').length;

  const printableRecords = printOnlySelected
    ? filteredAndSortedAssessments.filter(a => selectedIds.includes(a.id))
    : filteredAndSortedAssessments;

  const isManager = user.role === 'manager' || user.role === 'superadmin';
  const isSuperAdmin = user.role === 'superadmin';

  return (
    <SidebarLayout>
    <div className="min-h-screen bg-slate-50/50 dark:bg-slate-900 font-sans text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Print Specific Styles for Approved List / Detailed Report PDF */}
      <style>{`
        @media print {
          @page {
            size: ${printMode === 'detailed' ? 'A4 portrait' : 'A4 landscape'};
            margin: ${printMode === 'detailed' ? '6mm 8mm' : '10mm 12mm'};
          }
          body {
            background: #ffffff !important;
            color: #000000 !important;
            font-size: 10px !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print {
            display: none !important;
          }
          .print-only {
            display: block !important;
          }
          .page-break {
            page-break-after: always;
            break-after: page;
          }
          .print-table td, .print-table th {
            padding: 5px 8px !important;
            border: 1px solid #000000 !important;
          }
          .print-compact-table td, .print-compact-table th {
            padding: 3px 5px !important;
            border: 1px solid #000000 !important;
          }
        }
        @media screen {
          .print-only {
            display: none;
          }
        }
      `}</style>

      <main className="flex-1 w-full max-w-[1920px] mx-auto p-3 sm:p-6 lg:p-8 space-y-5 no-print">

        {/* Score toggle for personnel */}
        {user.role === 'personnel' && (
          <div className="flex justify-end mb-2 no-print">
            <button
              onClick={() => setShowScores(!showScores)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 border focus:outline-none ${
                showScores
                  ? 'bg-primary-50 border-primary-300 text-primary-700 hover:bg-primary-100'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400'
              }`}
              title={showScores ? 'Puan/Karar Gizle' : 'Puan/Karar Göster'}
            >
              {showScores ? <EyeOff size={16} /> : <Eye size={16} />}
              <span className="hidden sm:inline">{showScores ? 'Puan ve Kararları Gizle' : 'Puan ve Kararları Göster'}</span>
            </button>
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
              Gösterge Paneli
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-xs sm:text-sm font-medium">
              Hane inceleme ziyaretleri, gelişmiş arama/sıralama ve onay süreçleri.
              {lastRefreshedAt && (
                <span className="ml-2 text-primary-600 text-[10px] font-semibold">
                  ↻ Son güncelleme: {lastRefreshedAt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </p>
          </div>
          
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            {isManager && (
              <>
                <button
                  onClick={async () => {
                          const active = meetings.find(m => isMeetingActiveStrict(m));
                          if (active) {
                            await showAlert('Sistemde halihazırda kapanmamış aktif bir toplantı bulunuyor. Yeni toplantı oluşturmak için mevcut toplantının tarihi geçmeli veya manuel olarak kapatılmalıdır.', 'warning');
                          } else {
                            setNewMeetingModalOpen(true);
                          }
                        }}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-2 btn-accent px-4 py-2.5 text-xs sm:text-sm touch-manipulation"
                  title="Yeni bir toplantı oluştur"
                >
                  <Calendar size={18} />
                  <span>Yeni Toplantı Oluştur</span>
                </button>
              </>
            )}

            {(user.role === 'personnel' || isManager) && (
              <button 
                onClick={handleStartNewAssessment}
                className="w-full sm:w-auto flex items-center justify-center gap-2 btn-primary px-5 py-2.5 text-xs sm:text-sm font-extrabold touch-manipulation shadow-md shadow-primary-900/10 active:scale-95 transition-all"
                title="Aktif toplantıya doğrudan yeni bir hane incelemesi başlat"
              >
                <Plus size={18} />
                <span>Yeni İnceleme Başlat</span>
              </button>
            )}
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div className="bg-slate-900 text-white p-3.5 rounded-2xl shadow-lg flex flex-col sm:flex-row items-center justify-between gap-3 animate-fadeIn border border-slate-700/50">
            <div className="flex items-center gap-2.5 font-bold text-xs sm:text-sm">
              <span className="bg-primary-600 text-white px-2.5 py-1 rounded-lg text-xs font-black">
                {selectedIds.length} Kayıt Seçildi
              </span>
              <span className="text-slate-300 text-xs font-normal hidden sm:inline">
                Seçilen kayıtların tek sayfalık ayrıntılı A4 raporunu veya özet listesini yazdırabilirsiniz.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={handlePrintSelectedDetailed}
                className="bg-primary-600 hover:bg-primary-500 active:scale-95 text-white px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors shadow-sm"
                title="Seçilen her bir kaydın tek sayfalık resmi A4 detaylı raporunu yazdır"
              >
                <FileText size={15} />
                <span>Detaylı A4 Rapor Yazdır ({selectedIds.length})</span>
              </button>

              <button
                onClick={handlePrintSelectedList}
                className="bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors"
                title="Seçilen kayıtların özet tablosunu yazdır"
              >
                <Printer size={15} />
                <span>Özet Liste</span>
              </button>

              {isManager && (
                <button
                  onClick={() => {
                    let meetingToCheck = filterMeetingId ? meetings.find(m => m.id === filterMeetingId) : null;
                    if (!meetingToCheck && selectedIds.length > 0) {
                      const firstItem = assessments.find(a => a.id === selectedIds[0]);
                      if (firstItem) {
                        meetingToCheck = meetings.find(m => m.id === firstItem.meetingId);
                      }
                    }
                    if (meetingToCheck && !isMeetingActiveStrict(meetingToCheck)) {
                      showAlert('Bu toplantı geçmişte kaldığı veya sonlandırıldığı için grup ataması yapılamaz.', 'warning');
                      return;
                    }
                    setGroupModalOpen(true);
                  }}
                  className="bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Users size={15} />
                  <span>Gruba Ata</span>
                </button>
              )}

              {isManager && selectedPendingCount > 0 && (
                <button
                  onClick={openApproveSelectedModal}
                  className="bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <CheckCircle2 size={15} />
                  <span>Seçilenleri Onayla ({selectedPendingCount})</span>
                </button>
              )}
              {isManager && selectedApprovedCount > 0 && (
                <button
                  onClick={openRevokeSelectedModal}
                  className="bg-amber-600 hover:bg-amber-500 active:scale-95 text-white px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw size={15} />
                  <span>Onayı Kaldır ({selectedApprovedCount})</span>
                </button>
              )}
              <button
                onClick={() => setSelectedIds([])}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg font-bold text-xs transition-colors"
              >
                Temizle
              </button>
            </div>
          </div>
        )}

        <div className="card p-5 sm:p-6 mb-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <Search className="text-primary-600" size={20} />
                Hane Arama & Değerlendirme Geçmişi Sorgulama
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                T.C. Kimlik No, Ad Soyad veya Hane Numarası ile arama yaparak haneye ait yapılmış tüm geçmiş değerlendirmeleri ve toplantı detaylarını inceleyebilirsiniz.
              </p>
            </div>
            {householdSearchQuery && (
              <button
                onClick={() => setHouseholdSearchQuery('')}
                className="text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:text-slate-200 flex items-center gap-1 self-start sm:self-center bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 dark:bg-slate-700 px-3 py-1.5 rounded-lg transition-colors"
              >
                <X size={14} /> Aramayı Temizle
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              value={householdSearchQuery}
              onChange={(e) => setHouseholdSearchQuery(e.target.value)}
              placeholder="Hane No (Örn: HN-123), T.C. Kimlik No (11 hane) veya Başvuru Sahibi Ad Soyad..."
              className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-primary-500 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-900 focus:bg-white dark:bg-slate-800 transition-all shadow-inner"
            />
          </div>

          {householdSearchQuery.trim() !== '' && (
            <div className="mt-5 space-y-4">
              {householdSearchResults.length === 0 ? (
                <div className="p-6 text-center text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs font-semibold">
                  &quot;{householdSearchQuery}&quot; aramasına uygun hane veya değerlendirme kaydı bulunamadı.
                </div>
              ) : (
                householdSearchResults.map((hh) => (
                  <div key={hh.key} className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 sm:p-5 shadow-sm space-y-4">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-slate-800 p-3.5 rounded-lg border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-primary-100 text-primary-700 rounded-xl font-bold">
                          <Building2 size={22} />
                        </div>
                        <div>
                          <h4 className="text-base font-extrabold text-slate-900 dark:text-slate-100 leading-tight">{hh.applicantName}</h4>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                            <span className="flex items-center gap-1"><Hash size={13} className="text-slate-400"/> TC: <strong className="text-slate-800 dark:text-slate-200">{hh.applicantTc}</strong></span>
                            <span>•</span>
                            <span className="flex items-center gap-1"><Building2 size={13} className="text-slate-400"/> Hane No: <strong className="text-slate-800 dark:text-slate-200">{hh.householdNo}</strong></span>
                            {hh.phoneNumber && hh.phoneNumber !== '-' && (
                              <>
                                <span>•</span>
                                <span className="flex items-center gap-1"><Phone size={13} className="text-slate-400"/> {hh.phoneNumber}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="bg-primary-50 text-primary-800 px-3 py-1.5 rounded-lg text-xs font-extrabold border border-primary-100 self-start md:self-center shrink-0">
                        Toplam {hh.assessments.length} Değerlendirme
                      </div>
                    </div>

                    <div className="space-y-2.5 pl-2 border-l-2 border-primary-300">
                      {hh.assessments.map((item) => {
                        const meeting = meetings.find(m => m.id === item.meetingId);
                        const isApproved = item.status === 'approved';
                        return (
                          <div key={item.id} className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs hover:border-primary-300 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="bg-indigo-100 text-indigo-800 text-[11px] font-black px-2.5 py-0.5 rounded-md border border-indigo-200">
                                  Dosya No: {meeting?.meetingNo || 'Toplantısız / Münferit'}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                                  <Calendar size={13}/> {new Date(item.date).toLocaleDateString('tr-TR')}
                                </span>
                                {isApproved ? (
                                  <span className="bg-emerald-100 text-emerald-800 text-[10px] font-extrabold px-2 py-0.5 rounded border border-emerald-200">
                                    MÜDÜR ONAYLADI
                                  </span>
                                ) : (
                                  <span className="bg-amber-100 text-amber-800 text-[10px] font-extrabold px-2 py-0.5 rounded border border-amber-200">
                                    ONAY BEKLİYOR
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1">
                                <span className="font-bold text-slate-700 dark:text-slate-300">Puan: {isOldSystemRecord(item.result) && user?.role !== 'personnel' && (
  <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded border border-amber-200 mr-2 whitespace-nowrap">
    Eski Sistem: {item.result.totalScore}/155
  </span>
)}
<strong className={isRejectedRecord(item.result) ? 'text-red-600' : 'text-primary-700'}>{user?.role === 'personnel' && !showScores ? '***' : (isOldSystemRecord(item.result) ? calculateNewSystemScore(item.data).totalScore : item.result.totalScore)} Puan</strong></span>
                                <span className="font-bold text-slate-700 dark:text-slate-300">Karar: <strong className={isRejectedRecord(item.result) ? "text-red-600" : "text-emerald-700"}>{user?.role === "personnel" && !showScores ? "***" : isRejectedRecord(item.result) ? "KAPSAM DIŞI (RED)" : (item.result.assistance?.text || "-")}</strong></span>
                                <span className="text-slate-500 dark:text-slate-400">İnceleyen: {item.personnelName}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              <button
                                onClick={() => handlePrintSingleDetailed(item)}
                                className="bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shadow-xs"
                              >
                                <Printer size={13} /> Rapor (A4)
                              </button>
                              <Link
                                href={`/assessment/${item.id}`}
                                className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shadow-xs"
                              >
                                <FileText size={13} /> Detay
                              </Link>
                              <Link
                                href={`/assessment/${item.id}/edit`}
                                className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 shadow-xs"
                              >
                                <Pencil size={13} /> Düzenle
                              </Link>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {!filterMeetingId ? (
          <div className="card p-6 sm:p-8 min-h-[500px]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
              <div>
                <h3 className="text-lg font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                  <Calendar className="text-indigo-600" size={24} />
                  Toplantı Dosyaları (Arşiv & Geçmiş)
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  İncelemek istediğiniz herhangi bir geçmiş veya aktif toplantı dosyasını seçip kayıtlarına erişebilirsiniz.
                </p>
              </div>
              {(() => {
                const activeM = meetings.find(m => isMeetingActiveStrict(m));
                if (activeM) {
                  return (
                    <button
                      onClick={() => setFilterMeetingId(activeM.id)}
                      className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold shadow-sm transition-all"
                      title="Şu anki aktif toplantının kayıtlarını görüntüle"
                    >
                      <CheckCircle2 size={18} />
                      <span>Aktif Dosyaya Gir ({activeM.meetingNo})</span>
                    </button>
                  );
                }
                return null;
              })()}
            </div>

            {meetings.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center bg-slate-50 dark:bg-slate-900 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700">
                <div className="w-16 h-16 bg-white dark:bg-slate-800 rounded-full flex items-center justify-center shadow-sm mb-4">
                  <Calendar size={28} className="text-slate-400" />
                </div>
                <h4 className="text-lg font-bold text-slate-700 dark:text-slate-300 mb-2">Henüz Toplantı Bulunmuyor</h4>
                <p className="text-slate-500 dark:text-slate-400 max-w-md mx-auto text-sm">
                  {isManager 
                    ? "Sistemde hiç toplantı kaydı yok. Hane incelemelerini başlatmak için sağ üstteki butondan yeni bir toplantı oluşturunuz."
                    : "Henüz bir toplantı oluşturulmamış. Lütfen müdür yetkilinizin bir toplantı oluşturmasını bekleyiniz."}
                </p>
                {isManager && (
                  <button
                    onClick={async () => {
                          const active = meetings.find(m => isMeetingActiveStrict(m));
                          if (active) {
                            await showAlert('Sistemde halihazırda kapanmamış aktif bir toplantı bulunuyor. Yeni toplantı oluşturmak için mevcut toplantının tarihi geçmeli veya manuel olarak kapatılmalıdır.', 'warning');
                          } else {
                            setNewMeetingModalOpen(true);
                          }
                        }}
                    className="mt-6 flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-xl font-bold transition-all active:scale-95 shadow-md shadow-indigo-900/20"
                  >
                    <Plus size={20} />
                    İlk Toplantıyı Oluştur
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {meetings.map((m) => {
                  const mAssessments = assessments.filter(a => a.meetingId === m.id);
                  const mPending = mAssessments.filter(a => a.status !== 'approved').length;
                  const mApproved = mAssessments.filter(a => a.status === 'approved').length;
                  
                  const today = new Date();
                  today.setHours(0,0,0,0);
                  const mDate = new Date(m.date);
                  mDate.setHours(0,0,0,0);
                  const isClosedByManager = m.isClosed;
                  const isExpiredDate = mDate < today && !m.forceOpen;
                  const isLockedForPersonnel = isClosedByManager || isExpiredDate;

                  const isCurrentActive = isMeetingActiveStrict(m);

                  return (
                    <div 
                      key={m.id}
                      onClick={() => setFilterMeetingId(m.id)}
                      className={`group card card-interactive p-5 cursor-pointer relative overflow-hidden flex flex-col justify-between transition-all ${
                        isCurrentActive ? 'ring-2 ring-emerald-500 shadow-md bg-emerald-50/10 dark:bg-emerald-950/20' : ''
                      }`}
                    >
                      <div className="absolute top-0 right-0 w-24 h-24 bg-primary-50 rounded-bl-full -z-10 group-hover:bg-primary-100 transition-colors"></div>
                      
                      <div>
                        <div className="flex justify-between items-start mb-3">
                          <div className="flex items-center gap-2">
                            <div className={`p-2 rounded-lg ${isCurrentActive ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300' : 'bg-primary-100 text-primary-700'}`}>
                              <Calendar size={20} />
                            </div>
                            <span className="font-bold text-slate-800 dark:text-slate-200 text-lg">{m.meetingNo}</span>
                          </div>
                          
                          {isClosedByManager ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-black text-red-700 bg-red-100 px-2 py-0.5 rounded-md border border-red-200 shrink-0">
                              <Lock size={12} /> SONLANDIRILDI
                            </span>
                          ) : isExpiredDate ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-black text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-200 shrink-0">
                              <Lock size={12} /> GEÇMİŞ DOSYA
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/70 px-2.5 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-700 shrink-0 shadow-xs">
                              <CheckCircle2 size={12} /> AKTİF TOPLANTI (ŞU ANKİ)
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold mb-2 flex items-center justify-between gap-1">
                          <span className="flex items-center gap-1">
                            <Calendar size={13} className="text-slate-400" />
                            Toplantı Tarihi: <strong className="text-slate-800 dark:text-slate-200 font-extrabold">{new Date(m.date).toLocaleDateString('tr-TR')}</strong>
                          </span>
                          {isManager && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => handleOpenEditMeeting(m, e)}
                                className="text-xs text-primary-600 hover:text-primary-800 hover:bg-primary-50 px-2 py-0.5 rounded-lg font-extrabold flex items-center gap-1 transition-colors border border-primary-200"
                                title="Toplantı Bütçesini ve Bilgilerini Düzenle"
                              >
                                <Pencil size={12} /> Düzenle
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={(e) => handleDeleteMeeting(m, e)}
                                  className="text-xs text-red-600 hover:text-red-800 hover:bg-red-50 px-2 py-0.5 rounded-lg font-extrabold flex items-center gap-1 transition-colors border border-red-200"
                                  title="Toplantı Dosyasını Sil"
                                >
                                  <Trash2 size={12} /> Sil
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        
                        <p className="text-xs text-slate-600 dark:text-slate-400 mb-3 line-clamp-2 h-8">
                          {m.description || "Açıklama girilmemiş."}
                        </p>

                        {isManager && (() => {
                          const stats = meetingStatsMap.get(m.id);
                          const mBudget = m.budgetTL || 0;
                          const mPlanned = stats?.plannedAidTL || 0;
                          const isExceeded = mBudget > 0 && mPlanned > mBudget;
                          const excessTL = isExceeded ? mPlanned - mBudget : 0;
                          const pct = mBudget > 0 ? Math.min(100, Math.round((mPlanned / mBudget) * 100)) : 0;

                          return (
                            <div className="bg-slate-50 dark:bg-slate-900 rounded-xl p-3 border border-slate-200 dark:border-slate-700 mb-3 space-y-2">
                              <div className="flex items-center justify-between text-xs font-bold">
                                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                  <Wallet size={13} className="text-primary-600" /> Vakıf Bütçesi:
                                </span>
                                <span className="text-slate-900 dark:text-slate-100 font-extrabold">
                                  {mBudget > 0 ? `${mBudget.toLocaleString('tr-TR')} ₺` : 'Belirtilmedi'}
                                </span>
                              </div>

                              <div className="flex items-center justify-between text-xs font-bold">
                                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                                  <Banknote size={13} className="text-indigo-600" /> Yapılacak Yardım:
                                </span>
                                <span className="text-indigo-900 font-extrabold">
                                  {mPlanned.toLocaleString('tr-TR')} ₺
                                </span>
                              </div>

                              {mBudget > 0 && (
                                <div className="space-y-1 pt-1">
                                  <div className="flex justify-between items-center text-[10px] font-extrabold">
                                    <span className={isExceeded ? 'text-red-600' : 'text-slate-500 dark:text-slate-400'}>
                                      Bütçe Kullanımı: %{pct}
                                    </span>
                                    <span className={isExceeded ? 'text-red-600 font-black' : 'text-emerald-700'}>
                                      {isExceeded ? `+${excessTL.toLocaleString('tr-TR')} ₺ Aşım` : `${(mBudget - mPlanned).toLocaleString('tr-TR')} ₺ Kalan`}
                                    </span>
                                  </div>
                                  <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                                    <div 
                                      className={`h-full rounded-full transition-all duration-300 ${
                                        isExceeded ? 'bg-red-600' : pct > 80 ? 'bg-amber-500' : 'bg-emerald-500'
                                      }`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              )}

                              {isExceeded && (
                                <div className="bg-red-100 text-red-800 text-[10px] font-black p-1.5 rounded-lg border border-red-300 text-center animate-pulse flex items-center justify-center gap-1">
                                  <AlertCircle size={12} /> VAKIF BÜTÇESİ AŞILIYOR!
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      <div>
                        <div className="flex items-center gap-4 border-t border-slate-100 dark:border-slate-800 pt-3">
                          <div className="flex-1">
                            <p className="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Toplam Kayıt</p>
                            <p className="text-base font-black text-slate-800 dark:text-slate-200">{mAssessments.length}</p>
                          </div>
                          <div className="flex-1">
                            <p className="text-[10px] uppercase font-bold text-amber-500 mb-0.5">Bekleyen</p>
                            <p className="text-base font-black text-amber-600">{mPending}</p>
                          </div>
                          <div className="flex-1">
                            <p className="text-[10px] uppercase font-bold text-emerald-500 mb-0.5">Onaylı</p>
                            <p className="text-base font-black text-emerald-600">{mApproved}</p>
                          </div>
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          {isManager ? (
                            <button
                              type="button"
                              onClick={(e) => handleToggleMeetingStatus(m, e)}
                              className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs active:scale-95 ${
                                isLockedForPersonnel 
                                  ? 'bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300' 
                                  : 'bg-red-50 text-red-700 hover:bg-red-100 border border-red-200'
                              }`}
                            >
                              {isLockedForPersonnel ? (
                                <>
                                  <Unlock size={14} /> Toplantıyı Düzenlemeye Aç
                                </>
                              ) : (
                                <>
                                  <Lock size={14} /> Toplantıyı Sonlandır
                                </>
                              )}
                            </button>
                          ) : (
                            <div className="w-full text-[11px] text-center font-bold">
                              {isLockedForPersonnel ? (
                                <span className="text-red-600 flex items-center justify-center gap-1 bg-red-50 py-1.5 rounded-lg border border-red-100">
                                  <Lock size={13} /> Değişiklik Yapılamaz (Kilitli)
                                </span>
                              ) : (
                                <span className="text-emerald-700 flex items-center justify-center gap-1 bg-emerald-50 py-1.5 rounded-lg border border-emerald-100">
                                  <CheckCircle2 size={13} /> Kayıt Girişine Açık
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        
                        <div className="mt-2 w-full bg-primary-50 text-primary-700 font-bold text-xs py-2 rounded-xl text-center group-hover:bg-primary-600 group-hover:text-white transition-colors flex items-center justify-center gap-2">
                          <span>Dosyayı Aç</span>
                          <ArrowRight size={14} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
        <div className="card overflow-hidden animate-fadeIn">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 space-y-4">
             <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
               <div className="flex items-center gap-3">
                 <button 
                   onClick={() => setFilterMeetingId(null)}
                   className="flex items-center gap-2 px-3.5 py-2 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-bold text-xs transition-colors border border-slate-200 dark:border-slate-700 shadow-sm shrink-0"
                   title="Aktif dosyadan çıkıp tüm geçmiş toplantı dosyalarını görüntüle"
                 >
                   <ArrowLeft size={16} />
                   <span>Geçmiş Dosyalar</span>
                 </button>
                 <div>
                   <div className="flex items-center gap-2">
                     <h2 className="text-lg font-black text-slate-800 dark:text-slate-200">
                       {meetings.find(m => m.id === filterMeetingId)?.meetingNo} <span className="text-slate-400 font-medium text-sm">Toplantı Kayıtları</span>
                     </h2>
                     {(() => {
                       const currentM = meetings.find(m => m.id === filterMeetingId);
                       if (!currentM) return null;
                       const isActive = isMeetingActiveStrict(currentM);
                       return isActive ? (
                         <span className="inline-flex items-center gap-1 text-[11px] font-black text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-700">
                           <CheckCircle2 size={12} /> AKTİF DOSYA
                         </span>
                       ) : (
                         <span className="inline-flex items-center gap-1 text-[11px] font-black text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-300 dark:border-amber-700">
                           <Lock size={12} /> GEÇMİŞ DOSYA
                         </span>
                       );
                     })()}
                   </div>
                   <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                     Toplantı Tarihi: {meetings.find(m => m.id === filterMeetingId)?.date ? new Date(meetings.find(m => m.id === filterMeetingId)!.date).toLocaleDateString('tr-TR') : '-'}
                   </p>
                 </div>
               </div>

               <div className="flex flex-wrap items-center gap-2 shrink-0 self-start md:self-center">
                 {(() => {
                   const activeMeeting = meetings.find(m => isMeetingActiveStrict(m));
                   if (activeMeeting && filterMeetingId !== activeMeeting.id) {
                     return (
                       <button
                         onClick={() => setFilterMeetingId(activeMeeting.id)}
                         className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm"
                         title="Şu anki aktif toplantı dosyasına geri dön"
                       >
                         <CheckCircle2 size={15} />
                         <span>Aktif Dosyaya Dön ({activeMeeting.meetingNo})</span>
                       </button>
                     );
                   }
                   return null;
                 })()}

                 {isManager && filterMeetingId && (
                   <>
                     <button
                       onClick={() => {
                         const currentM = meetings.find(m => m.id === filterMeetingId);
                         if (currentM) handleOpenEditMeeting(currentM);
                       }}
                       className="bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-sm"
                     >
                       <Pencil size={15} />
                       <span>Toplantıyı Düzenle</span>
                     </button>
                     {isSuperAdmin && (
                       <button
                         onClick={() => {
                           const currentM = meetings.find(m => m.id === filterMeetingId);
                           if (currentM) handleDeleteMeeting(currentM);
                         }}
                         className="bg-red-600 hover:bg-red-700 active:scale-95 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-sm"
                       >
                         <Trash2 size={15} />
                         <span>Toplantıyı Sil</span>
                       </button>
                     )}
                   </>
                 )}
               </div>
             </div>

             {(() => {
               const currentM = meetings.find(m => m.id === filterMeetingId);
               if (!currentM) return null;

               const stats = meetingStatsMap.get(currentM.id);
               const mBudget = currentM.budgetTL || 0;
               const mPlanned = stats?.plannedAidTL || 0;
               const mApproved = stats?.approvedAidTL || 0;
               const isExceeded = mBudget > 0 && mPlanned > mBudget;
               const excessTL = isExceeded ? mPlanned - mBudget : 0;
               const remainingTL = mBudget - mPlanned;

               if (!isManager) {
                 return (
                   <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                     <div className="flex items-center gap-2">
                       <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Toplantı Hane Durumu:</span>
                       <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">{stats?.totalCount || 0} İnceleme Dosyası</span>
                     </div>
                     <div className="text-xs font-bold text-emerald-700">
                       {stats?.approvedCount || 0} Onaylı / {stats?.pendingCount || 0} Bekleyen
                     </div>
                   </div>
                 );
               }

               return (
                 <div className={`p-4 rounded-2xl border transition-all ${
                   isExceeded ? 'bg-red-50/80 border-red-300' : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                 }`}>
                   <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                     <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                       <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                         <Wallet size={12} className="text-primary-600" /> Vakıf Bütçesi
                       </span>
                       <p className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5">
                         {mBudget > 0 ? `${mBudget.toLocaleString('tr-TR')} ₺` : 'Bütçe Girilmemiş'}
                       </p>
                     </div>

                     <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                       <span className="text-[10px] uppercase font-bold text-indigo-500 flex items-center gap-1">
                         <Banknote size={12} className="text-indigo-600" /> Yapılacak Toplam Yardım
                       </span>
                       <p className="text-base font-black text-indigo-900 mt-0.5">
                         {mPlanned.toLocaleString('tr-TR')} ₺
                       </p>
                       <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">Onaylanan: {mApproved.toLocaleString('tr-TR')} ₺</p>
                     </div>

                     <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                       <span className="text-[10px] uppercase font-bold text-slate-400">Değerlendirilen Hane</span>
                       <p className="text-base font-black text-slate-800 dark:text-slate-200 mt-0.5">
                         {stats?.totalCount || 0} Hane
                       </p>
                       <p className="text-[10px] text-emerald-600 font-semibold">{stats?.approvedCount || 0} Onaylı / {stats?.pendingCount || 0} Bekleyen</p>
                     </div>

                     <div className={`p-3 rounded-xl border shadow-2xs ${
                       isExceeded ? 'bg-red-600 text-white border-red-700' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                     }`}>
                       <span className={`text-[10px] uppercase font-extrabold ${isExceeded ? 'text-red-100' : 'text-slate-400'}`}>
                         {isExceeded ? '🚨 Bütçe Aşım Miktarı' : 'Kalan Kullanılabilir Bütçe'}
                       </span>
                       <p className={`text-base font-black mt-0.5 ${isExceeded ? 'text-white' : 'text-emerald-700'}`}>
                         {mBudget === 0 
                           ? 'Sınırsız' 
                           : isExceeded 
                           ? `+${excessTL.toLocaleString('tr-TR')} ₺` 
                           : `${remainingTL.toLocaleString('tr-TR')} ₺`}
                       </p>
                     </div>
                   </div>

                   {isExceeded && (
                     <div className="mt-3 bg-red-600 text-white p-3 rounded-xl text-xs font-bold flex items-center gap-2 shadow-md animate-pulse">
                       <AlertCircle size={18} className="shrink-0" />
                       <div>
                         <p className="font-extrabold text-sm">🚨 VAKIF BÜTÇESİ AŞILIYOR UYARISI!</p>
                         <p className="text-red-100 font-medium text-xs mt-0.5">
                           Bu toplantı için belirlenen harcanabilir bütçe ({mBudget.toLocaleString('tr-TR')} ₺), yapılması planlanan toplam yardım tutarı ({mPlanned.toLocaleString('tr-TR')} ₺) nedeniyle <strong>{excessTL.toLocaleString('tr-TR')} ₺</strong> tutarında AŞILMAKTADIR.
                         </p>
                       </div>
                     </div>
                   )}
                 </div>
               );
             })()}
          </div>

          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
                <FileText size={16} className="text-primary-600" />
                Sosyal İnceleme Kayıtları
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Arama, filtreleme ve sütun bazlı sıralama ile tüm kayıtları inceleyip yönetebilirsiniz.</p>
            </div>
          </div>

          <div className="p-4 border-b border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/50/50 flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="relative w-full md:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ad soyad, TC kimlik, personel, karar..."
                className="w-full pl-9 pr-8 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 shadow-sm"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-slate-400 p-0.5"
                  title="Aramayı Temizle"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between md:justify-end gap-2.5 w-full md:w-auto">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400">
                <Calendar size={14} className="text-slate-500 dark:text-slate-400 shrink-0" />
                <span>Toplantı:</span>
                <select
                  value={filterMeetingId || ''}
                  onChange={(e: any) => {
                    if (e.target.value === 'all_files' || e.target.value === '') {
                      setFilterMeetingId(null);
                    } else {
                      setFilterMeetingId(e.target.value);
                    }
                  }}
                  className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold py-1.5 px-2.5 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-sm max-w-[170px] truncate"
                >
                  <option value="all_files">📁 Tüm Dosyaları Göster</option>
                  {meetings.map(m => {
                    const isActive = isMeetingActiveStrict(m);
                    return (
                      <option key={m.id} value={m.id}>
                        {isActive ? `🟢 ${m.meetingNo} (Aktif)` : `📁 ${m.meetingNo}`}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400">
                <Filter size={14} className="text-slate-500 dark:text-slate-400 shrink-0" />
                <span>Karar:</span>
                <select
                  value={filterDecision}
                  onChange={(e: any) => setFilterDecision(e.target.value)}
                  className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold py-1.5 px-2.5 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-sm"
                >
                  <option value="all">Tümü</option>
                  <option value="accepted">Kapsam İçi (Kabul)</option>
                  <option value="rejected">Kapsam Dışı (Red)</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400">
                <Filter size={14} className="text-slate-500 dark:text-slate-400 shrink-0" />
                <span>Onay Durumu:</span>
                <select
                  value={filterStatus}
                  onChange={(e: any) => setFilterStatus(e.target.value)}
                  className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold py-1.5 px-2.5 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-sm"
                >
                  <option value="all">Tümü</option>
                  <option value="approved">Onaylılar</option>
                  <option value="pending">Onaysızlar (Bekleyen)</option>
                </select>
              </div>

              {isManager && (
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400">
                  <Users size={14} className="text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Grup:</span>
                  <select
                    value={filterGroup}
                    onChange={(e: any) => setFilterGroup(e.target.value)}
                    className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 text-xs font-bold py-1.5 px-2.5 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-sm"
                  >
                    <option value="all">Tümü</option>
                    {Array.from(new Set(assessments.filter(a => !filterMeetingId || filterMeetingId === 'all' || a.meetingId === filterMeetingId).map(a => a.managerGroup || 'Gruplandırılmamış'))).sort().map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
              )}

              {(searchQuery || filterDecision !== 'all' || filterStatus !== 'all' || filterGroup !== 'all' || sortField !== 'date' || sortOrder !== 'desc') && (
                <button
                  onClick={resetAllFilters}
                  className="text-xs text-primary-700 hover:text-primary-900 font-bold underline flex items-center gap-1 px-2 py-1 rounded hover:bg-primary-50 transition-colors"
                >
                  <X size={12} /> Filtreleri Sıfırla
                </button>
              )}

              <button
                onClick={handlePrintSelectedDetailed}
                className="flex items-center gap-1.5 bg-primary-600 hover:bg-primary-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
                title="Seçilen kayıtların (veya seçilen tek kaydın) 1 sayfalık resmi A4 ayrıntılı raporunu yazdır/PDF yap"
              >
                <FileText size={14} />
                <span>Seçilenlerin Detaylı Raporu (A4) {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}</span>
              </button>

              <button
                onClick={() => handleExportExcel(false)}
                className="flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
                title="Mevcut filtrelenmiş ve sıralanmış hane listesini Excel (.xlsx) olarak indir"
              >
                <FileSpreadsheet size={15} />
                <span>Excel İndir (.xlsx)</span>
              </button>

              <button
                onClick={handlePrintCurrentList}
                className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-900 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95"
                title="Mevcut sıralama ve filtreye göre tüm listeyi PDF / Yazıcı çıktısı al"
              >
                <Printer size={14} />
                <span>Tüm Listeyi Yazdır</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-indigo-50/70 border-b border-indigo-100 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-indigo-900 flex items-center gap-1.5">
                <ListOrdered size={15} className="text-indigo-600 shrink-0" />
                <span>Özel Sıralama Yönetimi:</span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setSortField('customOrder');
                  setSortOrder('asc');
                }}
                className={`px-2.5 py-1 rounded-md font-bold text-xs flex items-center gap-1 transition-all border ${
                  sortField === 'customOrder'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                <ArrowUpDown size={12} />
                <span>Özel Sıraya Göre Listele</span>
              </button>

              <button
                onClick={handleAutoAssignCustomOrders}
                className="bg-white dark:bg-slate-800 hover:bg-indigo-100 text-indigo-900 border border-indigo-300 px-2.5 py-1 rounded-md font-bold text-xs flex items-center gap-1 shadow-sm transition-all active:scale-95"
              >
                <ListOrdered size={13} />
                <span>1..N Otomatik Sıra Ver</span>
              </button>
            </div>
          </div>

                    {(() => {
            const groupedAssessments = (() => {
              if (!filterMeetingId || !isManager) return [{ groupName: 'Tüm Kayıtlar', items: filteredAndSortedAssessments }];
              const map = new Map<string, Assessment[]>();
              filteredAndSortedAssessments.forEach(item => {
                const g = item.managerGroup || 'Gruplandırılmamış';
                if (!map.has(g)) map.set(g, []);
                map.get(g)!.push(item);
              });
              const sortedKeys = Array.from(map.keys()).sort((a, b) => {
                if (a === 'Gruplandırılmamış') return 1;
                if (b === 'Gruplandırılmamış') return -1;
                return String(a).localeCompare(String(b));
              });
              return sortedKeys.map(k => ({ groupName: k, items: map.get(k)! }));
            })();

            return (
              <div className="w-full space-y-6">
                {groupedAssessments.map(group => (
                  <div key={group.groupName} className="w-full bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                    {filterMeetingId && isManager && (
                      <div className="bg-slate-100 dark:bg-slate-800/80 px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                        <h4 className="font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
                          <Users size={16} className="text-primary-600"/>
                          {group.groupName} <span className="text-xs font-normal text-slate-500">({group.items.length} Kayıt)</span>
                        </h4>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => {
                              setSelectedIds(group.items.map(i => i.id));
                              setPrintMode('summary');
                              setPrintOnlySelected(true);
                              setTimeout(() => window.print(), 150);
                            }}
                            className="bg-slate-700 hover:bg-slate-600 active:scale-95 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm"
                            title="Bu Grubu Yazdır"
                          >
                            <Printer size={14} /> Yazdır
                          </button>
                          
                          <button
                            onClick={async () => {
                              setSelectedIds(group.items.map(i => i.id));
                              await handleExportExcel(group.items);
                            }}
                            className="bg-emerald-800 hover:bg-emerald-700 active:scale-95 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm"
                            title="Bu Grubu Excel'e Aktar"
                          >
                            <FileText size={14} /> Excel
                          </button>

                          {group.items.some(i => i.status !== 'approved') && (
                            <button
                              onClick={() => {
                                const pendingItems = group.items.filter(i => i.status !== 'approved');
                                setBatchModal({
                                  isOpen: true,
                                  type: 'approve_group',
                                  title: `Grubu Onayla: ${group.groupName}`,
                                  description: `Bu gruptaki ${pendingItems.length} adet onay bekleyen kayıt toplu olarak onaylanacaktır. Emin misiniz?`,
                                  targetItems: pendingItems,
                                  step: 'confirm',
                                  progress: 0,
                                  processedCount: 0,
                                  totalCount: pendingItems.length,
                                });
                              }}
                              className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm"
                            >
                              <CheckCircle2 size={14} /> Bu Grubu Onayla
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    
                    <div className="w-full overflow-x-auto">
                      <table className="hidden md:table w-full text-left border-collapse table-auto whitespace-nowrap md:whitespace-normal">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 text-[10px] uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
                  <th className="px-2 py-2.5 font-black text-center w-8">
                    <input
                      type="checkbox"
                      checked={group.items.length > 0 && group.items.every(item => selectedIds.includes(item.id))}
                      onChange={() => {
                        const allSelected = group.items.every(item => selectedIds.includes(item.id));
                        if (allSelected) {
                          setSelectedIds(prev => prev.filter(id => !group.items.find(i => i.id === id)));
                        } else {
                          const newIds = [...selectedIds];
                          group.items.forEach(i => { if (!newIds.includes(i.id)) newIds.push(i.id); });
                          setSelectedIds(newIds);
                        }
                      }}
                      className="rounded border-slate-300 dark:border-slate-600 text-primary-600 focus:ring-primary-500 cursor-pointer"
                    />
                  </th>
                  <th className="px-2 py-2.5 font-extrabold text-center w-16 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('customOrder')}>
                    <div className="flex items-center justify-center gap-1">Sıra {renderSortIcon('customOrder')}</div>
                  </th>
                  <th className="px-3 py-2.5 font-extrabold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('date')}>
                    <div className="flex items-center gap-1">Tarih {renderSortIcon('date')}</div>
                  </th>
                  <th className="px-3 py-2.5 font-extrabold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('applicantTc')}>
                    <div className="flex items-center gap-1">T.C. Kimlik {renderSortIcon('applicantTc')}</div>
                  </th>
                  <th className="px-3 py-2.5 font-extrabold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('applicantName')}>
                    <div className="flex items-center gap-1">Başvuru Sahibi Adı {renderSortIcon('applicantName')}</div>
                  </th>
                  <th className="px-3 py-2.5 font-extrabold text-center cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('householdSize')}>
                    <div className="flex items-center justify-center gap-1">Hane {renderSortIcon('householdSize')}</div>
                  </th>
                  {isManager && (
                    <th className="px-3 py-2.5 font-extrabold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('personnelName')}>
                      <div className="flex items-center gap-1">Personel {renderSortIcon('personnelName')}</div>
                    </th>
                  )}
                  <th className="px-3 py-2.5 font-extrabold text-center cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('totalScore')}>
                    <div className="flex items-center justify-center gap-1">Puan {renderSortIcon('totalScore')}</div>
                  </th>
                  <th className="px-3 py-2.5 font-extrabold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('status')}>
                    <div className="flex items-center gap-1">Onay Durumu {renderSortIcon('status')}</div>
                  </th>
                  <th className="px-3 py-2.5 font-extrabold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 group transition-colors select-none" onClick={() => handleSort('decision')}>
                    <div className="flex items-center gap-1">Karar / Yardım {renderSortIcon('decision')}</div>
                  </th>
                  <th className="px-3 py-2.5 font-extrabold text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {group.items.map((item) => {
                  const isSelected = selectedIds.includes(item.id);
                  const isApproved = item.status === 'approved';
                  const itemMeeting = meetings.find(m => m.id === item.meetingId);
                  const isSuperAdmin = user?.role === 'superadmin' || user?.role === 'super_admin';
                  const canDelete = !isApproved && (isSuperAdmin || (itemMeeting && isMeetingActiveStrict(itemMeeting)));
                  return (
                    <tr key={item.id} className={`transition-colors ${isSelected ? 'bg-primary-50/80 dark:bg-primary-950/30' : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/60'}`}>
                      <td className="px-2.5 py-2.5 text-center"><input type="checkbox" checked={isSelected} onChange={() => toggleSelectId(item.id)} className="rounded border-slate-300 dark:border-slate-600 text-primary-600 cursor-pointer" /></td>
                      <td className="px-2 py-2 text-center"><input type="number" value={item.customOrder ?? ''} onChange={(e) => handleUpdateCustomOrder(item, e.target.value ? parseInt(e.target.value) : undefined)} className="w-12 text-center border border-slate-300 dark:border-slate-600 rounded-md py-0.5 text-xs font-bold" /></td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400 font-medium">{new Date(item.date).toLocaleDateString('tr-TR')}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">{item.applicantTc}</td>
                      <td className="px-3 py-2.5 font-extrabold text-slate-900 dark:text-slate-100">{item.applicantName}</td>
                      <td className="px-3 py-2.5 text-center font-semibold">{item.householdSize}</td>
                      {isManager && <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{item.personnelName}</td>}
                      <td className={`px-3 py-2.5 text-center font-black ${isRejectedRecord(item.result) ? 'text-red-600 dark:text-red-400' : 'text-primary-700 dark:text-primary-400'}`}>
                        {user?.role === 'personnel' && !showScores ? '***' : (
                          <div className="flex flex-col items-center gap-0.5">
                            {isOldSystemRecord(item.result) && (
                              <span className="text-[9px] bg-amber-100 text-amber-800 px-1 py-0.5 rounded border border-amber-200 leading-none">
                                Eski: {item.result.totalScore}
                              </span>
                            )}
                            <span className="bg-primary-50 dark:bg-primary-950/60 border border-primary-200 dark:border-primary-800 px-2 py-0.5 rounded-full text-xs">
                              {isOldSystemRecord(item.result) ? calculateNewSystemScore(item.data).totalScore : item.result.totalScore}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-extrabold uppercase text-[10px] border ${
                          isApproved
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        }`}>
                          {isApproved ? <><CheckCircle2 size={11}/> ONAYLI</> : <><Clock size={11}/> BEKLİYOR</>}
                        </span>
                      </td>
                      <td className={`px-3 py-2.5 font-bold ${isRejectedRecord(item.result) ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {user?.role === "personnel" && !showScores ? "***" : isRejectedRecord(item.result) ? "KAPSAM DIŞI (RED)" : item.result.assistance?.text}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {isManager && !isApproved && (
                            <button onClick={() => handleSingleApprove(item)} className="bg-emerald-600 hover:bg-emerald-500 text-white p-1.5 rounded-lg transition-all shadow-2xs active:scale-95" title="Onayla">
                              <Check size={14} />
                            </button>
                          )}
                          <button onClick={() => handlePrintSingleDetailed(item)} className="bg-primary-600 hover:bg-primary-500 text-white p-1.5 rounded-lg transition-all shadow-2xs active:scale-95" title="Resmi A4 Rapor Yazdır">
                            <Printer size={14} />
                          </button>
                          <Link href={`/assessment/${item.id}`} className="bg-slate-800 hover:bg-slate-700 text-white p-1.5 rounded-lg transition-all shadow-2xs active:scale-95 inline-flex items-center justify-center" title="İnceleme Detayı">
                            <Eye size={14} />
                          </Link>
                          {!isApproved && (
                            <Link href={`/assessment/${item.id}/edit`} className="bg-amber-500 hover:bg-amber-600 text-white p-1.5 rounded-lg transition-all shadow-2xs active:scale-95 inline-flex items-center justify-center" title="Düzenle">
                              <Pencil size={14} />
                            </Link>
                          )}
                          {canDelete && (
                            <button onClick={() => handleDeleteSingle(item)} className="bg-rose-600 hover:bg-rose-500 text-white p-1.5 rounded-lg transition-all shadow-2xs active:scale-95" title="Sil">
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
                      </table>
            {/* MOBILE CARD VIEW */}
            <div className="md:hidden flex flex-col gap-3 mt-2 p-2">
              {group.items.map((item) => {
                const isSelected = selectedIds.includes(item.id);
                const isApproved = item.status === 'approved';
                const itemMeeting = meetings.find(m => m.id === item.meetingId);
                const isSuperAdmin = user?.role === 'superadmin' || user?.role === 'super_admin';
                const canDelete = !isApproved && (isSuperAdmin || (itemMeeting && isMeetingActiveStrict(itemMeeting)));
                return (
                  <div key={`mobile-${item.id}`} className={`p-4 rounded-xl border ${isSelected ? 'border-primary-400 bg-primary-50/50 dark:bg-primary-900/20' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'} shadow-sm relative transition-colors`}>
                    <div className="flex justify-between items-start mb-2">
                      <div className="flex items-center gap-2">
                        <input type="checkbox" checked={isSelected} onChange={() => toggleSelectId(item.id)} className="rounded border-slate-300 dark:border-slate-600 text-primary-600 w-4 h-4" />
                        <span className="font-black text-slate-800 dark:text-slate-200">{item.applicantName}</span>
                      </div>
                      <span className={`text-[10px] font-black px-2 py-1 rounded-md uppercase shrink-0 ${isApproved ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' : 'bg-amber-100 text-amber-700 border border-amber-200'}`}>
                        {isApproved ? 'ONAYLI' : 'BEKLİYOR'}
                      </span>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400 mb-3">
                      <div><span className="font-semibold text-slate-500">T.C:</span> {item.applicantTc}</div>
                      <div><span className="font-semibold text-slate-500">Tarih:</span> {new Date(item.date).toLocaleDateString('tr-TR')}</div>
                      <div><span className="font-semibold text-slate-500">Hane:</span> {item.householdSize} Kişi</div>
                      <div>
                        <span className="font-semibold text-slate-500">Puan:</span>{' '}
                        <strong className="text-slate-800 dark:text-slate-200">{user?.role === 'personnel' && !showScores ? '***' : item.result.totalScore}</strong>
                      </div>
                      <div className="col-span-2">
                        <span className="font-semibold text-slate-500">Karar:</span>{' '}
                        <strong className={item.result.isRejected ? 'text-red-600' : 'text-slate-800 dark:text-slate-200'}>
                          {user?.role === "personnel" && !showScores ? "***" : item.result.isRejected ? "RED" : item.result.assistance?.text}
                        </strong>
                      </div>
                      <div className="col-span-2 flex items-center gap-2 mt-1 bg-slate-50 dark:bg-slate-900 p-2 rounded-lg border border-slate-100 dark:border-slate-800">
                        <span className="font-bold text-slate-600 dark:text-slate-400">Sıra No:</span>
                        <input type="number" value={item.customOrder ?? ''} onChange={(e) => handleUpdateCustomOrder(item, e.target.value ? parseInt(e.target.value) : undefined)} className="w-16 text-center border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 focus:ring-1 focus:ring-indigo-500 text-slate-900 dark:text-slate-100 py-0.5" />
                      </div>
                    </div>
                    
                    <div className="flex flex-wrap gap-2 justify-end pt-3 border-t border-slate-100 dark:border-slate-700">
                      {isManager && !isApproved && (
                        <button onClick={() => handleSingleApprove(item)} className="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-bold transition-colors">
                          <CheckCircle2 size={14}/> Onayla
                        </button>
                      )}
                      <button onClick={() => handlePrintSingleDetailed(item)} className="bg-primary-600 hover:bg-primary-700 text-white px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-bold transition-colors">
                        <Printer size={14}/> Rapor
                      </button>
                      <Link href={`/assessment/${item.id}`} className="bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-bold transition-colors">
                        <FileText size={14}/> Detay
                      </Link>
                      <Link href={`/assessment/${item.id}/edit`} className="bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-bold transition-colors">
                        <Pencil size={14}/> Düzenle
                      </Link>
                      {canDelete && (
                        <button onClick={() => handleDeleteSingle(item)} className="bg-red-600 hover:bg-red-700 text-white px-2.5 py-1.5 rounded-lg font-bold transition-colors">
                          <Trash2 size={14}/>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
          </div>
        )}

      </main>

      {batchModal.isOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200 no-print">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-100 dark:border-slate-800 overflow-hidden relative">
            
            {/* STEP 1: CONFIRMATION DIALOG */}
            {batchModal.step === 'confirm' && (
              <div className="space-y-4 text-center">
                <div className="w-14 h-14 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto">
                  {batchModal.type.startsWith('approve') ? (
                    <ShieldCheck size={32} className="text-primary-600" />
                  ) : (
                    <RotateCcw size={32} className="text-amber-600" />
                  )}
                </div>

                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-slate-100">{batchModal.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-relaxed font-medium">
                    {batchModal.description}
                  </p>
                </div>

                <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 rounded-xl flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                  <span>İşlenecek Kayıt Sayısı:</span>
                  <span className="bg-primary-100 text-primary-900 px-2.5 py-1 rounded-md font-black text-sm">
                    {batchModal.totalCount} Adet Kayıt
                  </span>
                </div>

                <div className="flex items-center gap-2.5 pt-2">
                  <button
                    onClick={() => setBatchModal(prev => ({ ...prev, isOpen: false }))}
                    className="flex-1 bg-slate-100 dark:bg-slate-800/50 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 py-2.5 rounded-xl text-xs font-bold transition-colors"
                  >
                    Vazgeç
                  </button>
                  <button
                    onClick={executeBatchAction}
                    className={`flex-1 text-white py-2.5 rounded-xl text-xs font-black shadow-md transition-all active:scale-95 ${
                      batchModal.type.startsWith('approve')
                        ? 'bg-primary-600 hover:bg-primary-700 shadow-primary-900/20'
                        : 'bg-amber-600 hover:bg-amber-700 shadow-amber-900/20'
                    }`}
                  >
                    Evet, İşlemi Başlat
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: ANIMATED PERCENTAGE PROGRESS */}
            {batchModal.step === 'processing' && (
              <div className="space-y-5 text-center py-2">
                <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                  <RefreshCw size={40} className="animate-spin text-primary-600" />
                  <span className="absolute text-xs font-black text-primary-900">
                    %{batchModal.progress}
                  </span>
                </div>

                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100">Toplu İşlem Gerçekleştiriliyor...</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
                    Kayıtlar sırayla güncelleniyor. Lütfen tarayıcı penceresini kapatmayınız.
                  </p>
                </div>

                {/* Percentage Display & Progress Bar */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span className="text-slate-600 dark:text-slate-400">İlerleme Durumu</span>
                    <span className="text-primary-700 font-black text-sm">%{batchModal.progress}</span>
                  </div>

                  <div className="w-full bg-slate-100 dark:bg-slate-800/50 rounded-full h-4 p-0.5 border border-slate-200 dark:border-slate-700 overflow-hidden shadow-inner">
                    <div 
                      className="bg-gradient-to-r from-primary-600 to-emerald-500 h-3 rounded-full transition-all duration-200 ease-out shadow-sm"
                      style={{ width: `${batchModal.progress}%` }}
                    />
                  </div>

                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 text-right">
                    {batchModal.processedCount} / {batchModal.totalCount} Kayıt İşlendi
                  </div>
                </div>
              </div>
            )}

            {/* STEP 3: DONE */}
            {batchModal.step === 'done' && (
              <div className="space-y-4 text-center py-2">
                <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto animate-bounce">
                  <CheckCircle2 size={38} />
                </div>

                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-slate-100">İşlem Tamamlandı!</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-1">
                    Toplam <strong className="text-slate-900 dark:text-slate-100">{batchModal.totalCount} adet</strong> sosyal inceleme kaydı için toplu güncelleme başarıyla gerçekleştirildi.
                  </p>
                </div>

                <button
                  onClick={() => {
                    setBatchModal(prev => ({ ...prev, isOpen: false }));
                    setSelectedIds([]);
                  }}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold py-3 rounded-xl text-xs shadow-md shadow-emerald-900/20 active:scale-95 transition-all"
                >
                  Tamam, Listeye Dön
                </button>
              </div>
            )}

          </div>
        </div>
      )}

      {/* GROUP ASSIGNMENT MODAL */}
      {groupModalOpen && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200 no-print">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-100 dark:border-slate-800">
            <h3 className="text-lg font-black text-slate-900 dark:text-slate-100 mb-2">Seçilenleri Gruba Ata</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Seçili {selectedIds.length} adet kaydı bir gruba atayarak toplantı içerisinde kategorize edebilirsiniz.
            </p>
            
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Grup Adı</label>
                <input
                  type="text"
                  value={groupNameInput}
                  onChange={e => setGroupNameInput(e.target.value)}
                  placeholder="Örn: Riskli Haneler, Ekstra Yardım vb. (Boş bırakarak gruptan çıkarabilirsiniz)"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={() => setGroupModalOpen(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 px-4 py-2.5 rounded-xl font-bold text-sm transition-colors"
                >
                  İptal
                </button>
                <button
                  onClick={handleAssignGroup}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm transition-colors shadow-md shadow-indigo-900/20"
                >
                  Gruba Ata
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* PRINT-ONLY SECTIONS (SUMMARY LIST OR DETAILED SINGLE A4 REPORTS)          */}
      {/* ========================================================================= */}

      <div className="print-only w-full bg-white dark:bg-slate-800 text-black p-0 m-0 leading-tight">
        {printMode === 'summary' ? (
          /* SUMMARY TABLE PRINT LAYOUT */
          <div>
            {/* Official Document Header */}
            <div className="text-center border-b-2 border-black pb-2 mb-3">
              <p className="text-xs font-bold uppercase tracking-widest">T.C.</p>
              <p className="text-sm font-black uppercase tracking-wider">SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI</p>
              <p className="text-xs font-extrabold tracking-widest uppercase mt-0.5">
                {printOnlySelected
                  ? `SEÇİLEN SOSYAL İNCELEME KAYITLARI LİSTESİ (${printableRecords.length} KAYIT)`
                  : filterStatus === 'approved' 
                  ? 'MÜDÜR TARAFINDAN ONAYLANAN SOSYAL İNCELEME KAYITLARI LİSTESİ' 
                  : filterStatus === 'pending'
                  ? 'ONAY BEKLEYEN SOSYAL İNCELEME KAYITLARI LİSTESİ'
                  : 'SOSYAL İNCELEME KAYITLARI DİNAMİK LİSTESİ'}
              </p>
              <p className="text-[9px] text-slate-700 dark:text-slate-300 mt-1 flex items-center justify-center gap-3">
                <span>Rapor Tarihi: {new Date().toLocaleDateString('tr-TR')}</span>
                <span>•</span>
                <span>Toplam Kayıt: <strong>{printableRecords.length}</strong></span>
                <span>•</span>
                <span>
                  Sıralama Kriteri: <strong>
                    {sortField === 'customOrder' ? 'Özel Sıra No' :
                     sortField === 'date' ? 'Ziyaret Tarihi' :
                     sortField === 'applicantTc' ? 'T.C. Kimlik No' :
                     sortField === 'applicantName' ? 'Başvuru Sahibi Adı' :
                     sortField === 'householdSize' ? 'Hane Kişi Sayısı' :
                     sortField === 'personnelName' ? 'İnceleyen Personel' :
                     sortField === 'totalScore' ? 'Toplam Puan' :
                     sortField === 'status' ? 'Onay Durumu' : 'Karar / Yardım Tipi'} 
                    ({sortOrder === 'asc' ? 'Artan' : 'Azalan'})
                  </strong>
                </span>
                {printOnlySelected ? (
                  <>
                    <span>•</span>
                    <span>Filtre: <strong>Özel Seçilmiş Kayıtlar ({printableRecords.length})</strong></span>
                  </>
                ) : searchQuery ? (
                  <>
                    <span>•</span>
                    <span>Arama: <strong>&quot;{searchQuery}&quot;</strong></span>
                  </>
                ) : null}
              </p>
            </div>

            {(() => {
              const printGroups = new Map<string, Assessment[]>();
              printableRecords.forEach(item => {
                const g = item.managerGroup || 'Gruplandırılmamış';
                if (!printGroups.has(g)) printGroups.set(g, []);
                printGroups.get(g)!.push(item);
              });
              const sortedPrintGroups = Array.from(printGroups.keys()).sort((a, b) => {
                if (a === 'Gruplandırılmamış') return 1;
                if (b === 'Gruplandırılmamış') return -1;
                return String(a).localeCompare(String(b));
              });

              if (printableRecords.length === 0) {
                return (
                  <table className="w-full border-collapse border border-black text-[9px] mb-6 print-table">
                    <tbody>
                      <tr>
                        <td colSpan={9} className="p-4 text-center font-bold text-slate-500">
                          {printOnlySelected ? 'Seçilen herhangi bir sosyal inceleme kaydı bulunmamaktadır.' : 'Arama ve filtreleme kriterlerine uygun kayıt bulunmamaktadır.'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                );
              }

              return sortedPrintGroups.map(groupName => {
                const groupItems = printGroups.get(groupName)!;
                return (
                  <div key={groupName} className="mb-6 break-inside-avoid">
                    <h4 className="text-[11px] font-black uppercase tracking-wider mb-2 border-l-4 border-black pl-2">
                      {groupName} ({groupItems.length} KAYIT)
                    </h4>
                    <table className="w-full border-collapse border border-black text-[9px] print-table">
                      <thead>
                        <tr className="bg-slate-200 text-black font-extrabold uppercase border-b border-black">
                          <th className="p-1 text-center w-12">SIRA NO</th>
                          <th className="p-1 text-center w-24">T.C. KİMLİK NO</th>
                          <th className="p-1 text-left">BAŞVURU SAHİBİ ADI SOYADI</th>
                          <th className="p-1 text-center w-14">HANE KİŞİ</th>
                          <th className="p-1 text-left w-36">İNCELENEN ADRES / MAH.</th>
                          <th className="p-1 text-center w-20">ZİYARET TARİHİ</th>
                          <th className="p-1 text-center w-16">PUAN</th>
                          <th className="p-1 text-center w-20">YARDIM MİKTARI</th>
                          <th className="p-1 text-center w-24">ONAY DURUMU</th>
                          <th className="p-1 text-left w-36">KARAR / YARDIM TİPİ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {groupItems.map((item, idx) => (
                          <tr key={item.id} className="border-b border-black">
                            <td className="p-1 text-center font-bold">{item.customOrder !== undefined && item.customOrder !== null ? item.customOrder : idx + 1}</td>
                            <td className="p-1 text-center font-bold">{item.applicantTc || '-'}</td>
                            <td className="p-1 font-black uppercase">{item.applicantName}</td>
                            <td className="p-1 text-center font-bold">{item.householdSize} kişi</td>
                            <td className="p-1 truncate max-w-[140px]">{item.applicantAddress || '-'}</td>
                            <td className="p-1 text-center">{new Date(item.date).toLocaleDateString('tr-TR')}</td>
                            <td className={`p-1 text-center font-black ${isRejectedRecord(item.result) ? 'text-red-600 print-exact' : ''}`}>{user?.role === 'personnel' && !showScores ? '***' : item.result.totalScore} Puan</td>
                            <td className="p-1 text-center font-bold">{isRejectedRecord(item.result) ? '-' : (item.result.assistance?.amount ? `${item.result.assistance.amount} TL` : '0 TL')}</td>
                            <td className="p-1 text-center font-bold uppercase">{item.status === 'approved' ? 'ONAYLANDI' : 'ONAY BEKLEYEN'}</td>
                            <td className={`p-1 font-bold uppercase ${isRejectedRecord(item.result) ? 'text-red-600 print-exact' : ''}`}>{user?.role === "personnel" && !showScores ? "***" : isRejectedRecord(item.result) ? "KAPSAM DIŞI (RED)" : item.result.assistance?.text}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              });
            })()}

            {/* Signature Block at Bottom */}
            <div className="border border-black p-3 mt-8">
              <p className="text-[9px] italic text-slate-700 dark:text-slate-300 mb-4">
                * İşbu liste Sosyal Yardımlaşma ve Dayanışmayı Teşvik Kanunu kapsamında oluşturulan resmi özet inceleme belgesidir.
              </p>

              <div className="flex justify-between items-start text-[10px] px-8 pt-2">
                <div className="text-center w-5/12">
                  <p className="font-bold uppercase tracking-wider">SOSYAL YARDIM VE İNCELEME GÖREVLİSİ</p>
                  <p className="font-semibold mt-2">Adı Soyadı: <span className="inline-block border-b border-black w-36 text-left">&nbsp;</span></p>
                  <p className="text-[9px] text-slate-600 dark:text-slate-400 mt-1">Unvan: Sosyal Yardım ve İnceleme Görevlisi</p>
                  <p className="text-[9px] text-slate-600 dark:text-slate-400 mt-0.5">Tarih: {new Date().toLocaleDateString('tr-TR')}</p>
                  <div className="mt-8 pt-1 border-t border-dashed border-black w-3/4 mx-auto text-[9px] font-bold">
                    İmza / Mühür
                  </div>
                </div>

                <div className="text-center w-5/12">
                  <p className="font-bold uppercase tracking-wider">VAKIF MÜDÜRÜ</p>
                  <p className="font-semibold mt-2">Adı Soyadı: <span className="inline-block border-b border-black w-36 text-left">&nbsp;</span></p>
                  <p className="text-[9px] text-slate-600 dark:text-slate-400 mt-1">Unvan: SYDV Vakıf Müdürü</p>
                  <div className="mt-8 pt-1 border-t border-dashed border-black w-3/4 mx-auto text-[9px] font-bold">
                    İmza / Mühür
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* DETAILED 1-PAGE PER RECORD PRINT LAYOUT */
          <div>
            {printableRecords.length === 0 ? (
              <div className="p-8 text-center font-bold text-slate-500 dark:text-slate-400">
                Detaylı raporu yazdırılacak seçili kayıt bulunmamaktadır.
              </div>
            ) : (
              printableRecords.map((item, index) => {
                const state = item.data || {};
                const calc = item.result || {};
                const disadvantages = getDisadvantagesList(state);
                const education = getEducationList(state);
                const housing = getHousingList(state);
                const fragility = getFragilityList(state);
                const appliances = getAppliancesText(state);

                return (
                  <div key={item.id} className={`${index !== printableRecords.length - 1 ? 'page-break ' : ''}w-full bg-white dark:bg-slate-800 text-black p-0 m-0 leading-tight pb-4`}>
                    {/* Official Letterhead */}
                    <div className="text-center border-b-2 border-black pb-1.5 mb-2">
                      <p className="text-[9px] font-bold uppercase tracking-widest">T.C.</p>
                      <p className="text-xs font-black uppercase tracking-wider">SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI</p>
                      <p className="text-[10px] font-extrabold tracking-widest uppercase mt-0.5">RESMİ SOSYAL İNCELEME VE DEĞERLENDİRME RAPORU</p>
                    </div>

                    {/* Top Info Table */}
                    <table className="w-full border-collapse border border-black text-[9px] mb-2 print-compact-table">
                      <tbody>
                        <tr className="border-b border-black bg-slate-100 dark:bg-slate-800/50">
                          <td className="border-r border-black font-bold p-1 w-1/6">SIRA NO:</td>
                          <td className="border-r border-black p-1 w-1/6 font-black">{item.customOrder !== undefined && item.customOrder !== null ? item.customOrder : '-'}</td>
                          <td className="border-r border-black font-bold p-1 w-1/6">T.C. KİMLİK NO:</td>
                          <td className="border-r border-black p-1 w-1/6 font-bold">{item.applicantTc || '-'}</td>
                          <td className="border-r border-black font-bold p-1 w-1/6">BAŞVURU SAHİBİ:</td>
                          <td className="p-1 w-1/6 font-black uppercase">{item.applicantName}</td>
                        </tr>
                        <tr className="border-b border-black">
                          <td className="border-r border-black font-bold p-1">TELEFON:</td>
                          <td className="border-r border-black p-1">{item.phoneNumber || '-'}</td>
                          <td className="border-r border-black font-bold p-1">HANE KİŞİ SAYISI:</td>
                          <td className="border-r border-black p-1 font-bold">{item.householdSize} kişi</td>
                          <td className="border-r border-black font-bold p-1">ZİYARET TARİHİ:</td>
                          <td className="p-1 font-bold">{new Date(item.date).toLocaleDateString('tr-TR')}</td>
                        </tr>
                        <tr className="border-b border-black">
                          <td className="border-r border-black font-bold p-1">HANE REF NO:</td>
                          <td className="border-r border-black p-1">{item.householdNo || '-'}</td>
                          <td className="border-r border-black font-bold p-1">İKAMET ADRESİ:</td>
                          <td colSpan={3} className="p-1">{item.applicantAddress || '-'}</td>
                        </tr>
                      </tbody>
                    </table>

                    {/* Evaluation Criteria Matrix */}
                    <div className="mb-2">
                      <div className="bg-slate-200 dark:bg-slate-700 border border-black font-bold p-1 text-[8.5px] text-center uppercase tracking-wide mb-1">
                        SOSYAL İNCELEME SEÇENEKLERİ VE PUANLAMA KRİTERLERİ DETAYI
                      </div>

                      <table className="w-full border-collapse border border-black text-[8px] print-compact-table">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-800/50 border-b border-black">
                            <th className="border-r border-black p-1 text-left w-1/5">KATEGORİ</th>
                            <th className="border-r border-black p-1 text-left">İŞARETLENEN / TESPİT EDİLEN SEÇENEKLER</th>
                            <th className="p-1 text-center w-14">PUAN</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-b border-black">
                            <td className="border-r border-black p-1 font-bold">A. Ekonomik Durum</td>
                            <td className="border-r border-black p-1">
                              {getIncomeText(state.income)}
                              {state.noWorker && " • Hanede çalışan yok (+3 Pn)"}
                              {state.noRegularIncome && " • Düzenli gelir yok (+2 Pn)"}
                              {state.noSgk && " • SGK kaydı yok (+2 Pn)"}
                            </td>
                            <td className="p-1 text-center font-bold">{calc.scoreA} / 25</td>
                          </tr>

                          <tr className="border-b border-black">
                            <td className="border-r border-black p-1 font-bold">B. Dezavantajlı Bireyler</td>
                            <td className="border-r border-black p-1">
                              {disadvantages.length > 0 ? disadvantages.join(" • ") : "Mevcut Değil"}
                            </td>
                            <td className="p-1 text-center font-bold">{calc.scoreB} / 25</td>
                          </tr>

                          <tr className="border-b border-black">
                            <td className="border-r border-black p-1 font-bold">C. Sosyal Kırılganlık ve Nüfus</td>
                            <td className="border-r border-black p-1">
                              {fragility.length > 0 ? fragility.join(" • ") : "Özel kırılganlık maddesi yok"}
                            </td>
                            <td className="p-1 text-center font-bold">{calc.scoreC} / 15</td>
                          </tr>

                          <tr className="border-b border-black">
                            <td className="border-r border-black p-1 font-bold">D. Eğitim ve Çocuk</td>
                            <td className="border-r border-black p-1">
                              {education.length > 0 ? education.join(" • ") : "Eğitim gören çocuk kaydı yok"}
                            </td>
                            <td className="p-1 text-center font-bold">{calc.scoreD} / 15</td>
                          </tr>

                          <tr className="border-b border-black">
                            <td className="border-r border-black p-1 font-bold">E. Barınma ve Temel Eşya</td>
                            <td className="border-r border-black p-1">
                              <strong>Barınma:</strong> {housing.length > 0 ? housing.join(" • ") : "Standart konut"} <br />
                              <strong>Eşya:</strong> {appliances}
                            </td>
                            <td className="p-1 text-center font-bold">{calc.scoreE} / 10</td>
                          </tr>

                          <tr className="border-b border-black">
                            <td className="border-r border-black p-1 font-bold">F. İnceleme Kanaati</td>
                            <td className="border-r border-black p-1">
                              Yaşam Koşulları: {state.f_yasamKosullari || 0}/5 • Aciliyet: {state.f_aciliyet || 0}/5 • Sosyal Destek: {state.f_sosyalDestek || 0}/5 • Risk: {state.f_risk || 0}/5
                            </td>
                            <td className="p-1 text-center font-bold">{calc.scoreF ?? 0} / 10</td>
                          </tr>

                          {(calc.scorePenalty ?? 0) > 0 && (
                            <tr className="border-b border-black bg-red-50">
                              <td className="border-r border-black p-1 font-bold text-red-700">Varlık Testi / Ceza Kesintisi</td>
                              <td className="border-r border-black p-1 text-red-700 font-semibold">
                                {[
                                  state.a_aracSahibi && 'Araç Tescil Kaydı (−15 Pn)',
                                  state.a_birdenFazlaTasinmaz && '2+ Taşınmaz Kaydı (−20 Pn)',
                                  state.a_aktifSgkPrim && 'Aktif SGK Prim Kaydı (−5 Pn)',
                                  state.a_son3AyYardimAldi && (state.a_son3AyYardimKisi || 0) > 0 && `Son 3 Ay Mükerrer Yardım: ${state.a_son3AyYardimKisi} Kişi (−${state.a_son3AyYardimKisi * 5} Pn)`
                                ].filter(Boolean).join(' • ')}
                              </td>
                              <td className="p-1 text-center font-bold text-red-700">−{calc.scorePenalty}</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* System Check & Final Decision Box */}
                    <table className="w-full border-collapse border border-black text-[8.5px] mb-2 print-compact-table">
                      <tbody>
                        <tr className="border-b border-black bg-slate-100">
                          <td className="border-r border-black font-bold p-1 w-1/3">ZORUNLU KONTROLLER (SGK/TAPU/ARAÇ):</td>
                          <td className="border-r border-black p-1 font-bold text-emerald-800">YAPILDI (EKSİKSİZ)</td>
                          <td className="border-r border-black font-bold p-1 w-1/4">GERÇEĞE AYKIRI BEYAN:</td>
                          <td className="p-1 font-bold">{state.falseStatement ? 'TESPİT EDİLDİ (RED)' : 'YOK'}</td>
                        </tr>
                        <tr className="border-b border-black">
                          <td className="border-r border-black font-bold p-1">HESAPLANAN TOPLAM PUAN:</td>
                          <td className={`border-r border-black p-1 text-xs font-black ${isRejectedRecord(calc) ? 'text-red-600 print-exact' : ''}`}>{calc.totalScore} / {isOldSystemRecord(calc) ? 155 : 100}</td>
                          <td className="border-r border-black font-bold p-1">TAVSİYE EDİLEN KARAR:</td>
                          <td className={`p-1 font-extrabold text-[10px] uppercase ${isRejectedRecord(calc) ? 'text-red-600 print-exact' : ''}`}>{isRejectedRecord(calc) ? 'KAPSAM DIŞI (RED)' : calc.assistance?.text}</td>
                        </tr>
                      </tbody>
                    </table>

                    {/* Official Note */}
                    <p className="text-[7.5px] italic text-slate-700 mb-3">
                      * Bu rapor, 3294 Sayılı Sosyal Yardımlaşma ve Dayanışmayı Teşvik Kanunu kapsamında SYDV Sosyal İnceleme Görevlisi tarafından yerinde yapılan ev ziyareti neticesinde düzenlenmiş resmi inceleme belgesidir.
                    </p>

                    {/* OFFICIAL SIGNATURE BLOCK */}
                    <div className="border border-black p-2 rounded-none mt-2">
                      <div className="flex justify-between items-start text-[8.5px] pt-1 px-4">
                        
                        {/* Personnel Signature */}
                        <div className="text-center w-5/12">
                          <p className="font-bold uppercase tracking-wider">SOSYAL YARDIM VE İNCELEME GÖREVLİSİ</p>
                          <p className="font-semibold text-slate-800 mt-1">Adı Soyadı: <span className="inline-block border-b border-black w-36 text-left">&nbsp;</span></p>
                          <p className="text-[7.5px] text-slate-600">Unvan: Sosyal Yardım ve İnceleme Görevlisi</p>
                          <p className="text-[7.5px] text-slate-600 mt-0.5">Tarih: {new Date(item.date).toLocaleDateString('tr-TR')}</p>
                          <div className="mt-5 pt-1 border-t border-dashed border-black w-3/4 mx-auto text-[8px] font-bold">
                            İmza / Mühür
                          </div>
                        </div>

                        {/* Manager Signature */}
                        <div className="text-center w-5/12">
                          <p className="font-bold uppercase tracking-wider">VAKIF MÜDÜRÜ</p>
                          <p className="font-semibold text-slate-800 mt-1">Adı Soyadı: <span className="inline-block border-b border-black w-36 text-left">&nbsp;</span></p>
                          <p className="text-[7.5px] text-slate-600">Unvan: SYDV Vakıf Müdürü</p>
                          <p className="text-[7.5px] text-slate-600 mt-0.5">Onay Durumu: {item.status === 'approved' ? 'ONAYLANDI' : 'ONAY BEKLİYOR'}</p>
                          <div className="mt-5 pt-1 border-t border-dashed border-black w-3/4 mx-auto text-[8px] font-bold">
                            İmza / Mühür
                          </div>
                        </div>

                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Create New Meeting Modal (Manager) */}
      <AnimatePresence>
        {newMeetingModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 no-print"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="bg-indigo-600 px-6 py-4 flex items-center justify-between">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Calendar size={20} />
                  Yeni Toplantı Oluştur
                </h3>
                <button onClick={() => setNewMeetingModalOpen(false)} className="text-white/70 hover:text-white p-1 rounded-full hover:bg-indigo-500 transition-colors">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Toplantı No (Örn: 2026/01)</label>
                  <input
                    type="text"
                    value={newMeetingData.meetingNo}
                    onChange={(e) => setNewMeetingData({ ...newMeetingData, meetingNo: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 font-bold"
                    placeholder="2026/01"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Toplantı Tarihi</label>
                  <input
                    type="date"
                    value={newMeetingData.date}
                    onChange={(e) => setNewMeetingData({ ...newMeetingData, date: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                    <Wallet size={15} className="text-primary-600" />
                    <span>Harcanabilir Vakıf Bütçesi Tutarı (TL)</span>
                  </label>
                  <input
                    type="number"
                    value={newMeetingData.budgetTL}
                    onChange={(e) => setNewMeetingData({ ...newMeetingData, budgetTL: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 font-black text-slate-900 dark:text-slate-100"
                    placeholder="Örn: 250000"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Bu toplantı için ayrılan harcanabilir Vakıf kaynağı. Belirtilmezse sınırsız kabul edilir.</p>
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Açıklama (İsteğe Bağlı)</label>
                  <textarea
                    value={newMeetingData.description}
                    onChange={(e) => setNewMeetingData({ ...newMeetingData, description: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 min-h-[70px]"
                    placeholder="Toplantı içeriği vb."
                  />
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-slate-900 px-6 py-4 flex justify-end gap-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  onClick={() => setNewMeetingModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:bg-slate-900"
                >
                  İptal
                </button>
                <button
                  onClick={async () => {
                    if (!newMeetingData.meetingNo || !newMeetingData.date) {
                      await showAlert('Lütfen toplantı numarası ve tarihini giriniz.', 'warning');
                      return;
                    }
                    // Client-side duplicate meetingNo check
                    const duplicateExists = meetings.some(m => m.meetingNo === newMeetingData.meetingNo);
                    if (duplicateExists) {
                      await showAlert(`"${newMeetingData.meetingNo}" isimli bir toplantı dosyası zaten mevcut. Lütfen farklı bir dosya numarası giriniz.`, 'warning');
                      return;
                    }
                    try {
                      const newMeeting: Meeting = {
                        id: Date.now().toString(),
                        meetingNo: newMeetingData.meetingNo,
                        date: newMeetingData.date,
                        createdAt: new Date().toISOString(),
                        managerName: user.name,
                        description: newMeetingData.description,
                        budgetTL: newMeetingData.budgetTL ? Number(newMeetingData.budgetTL) : 0,
                      };
                      await saveMeeting(newMeeting);
                      if (meetings.length === 0) {
                        const { migrateAssessmentsToMeeting } = await import('@/lib/db');
                        await migrateAssessmentsToMeeting(newMeeting.id);
                        await reloadAssessments();
                      }
                      const updated = await getAllMeetings();
                      setMeetings(updated);
                      setFilterMeetingId(newMeeting.id);
                      setNewMeetingModalOpen(false);
                      setNewMeetingData({ meetingNo: '', date: '', description: '', budgetTL: '' });
                    } catch (err: any) {
                      await showAlert(err?.message || 'Toplantı oluşturulurken bir hata oluştu.', 'warning');
                    }
                  }}
                  className="px-5 py-2.5 rounded-xl font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-900/20 active:scale-95 transition-all"
                >
                  Kaydet ve Oluştur
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit Existing Meeting Modal (Manager) */}
      <AnimatePresence>
        {editMeetingModalOpen && editingMeeting && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 no-print"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="bg-gradient-to-r from-primary-700 to-indigo-700 px-6 py-4 flex items-center justify-between text-white">
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <Pencil size={18} />
                  Toplantı Bütçesi ve Bilgilerini Düzenle
                </h3>
                <button onClick={() => setEditMeetingModalOpen(false)} className="text-white/80 hover:text-white p-1 rounded-full hover:bg-white dark:bg-slate-800/10 transition-colors">
                  <X size={20} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Toplantı No (Örn: 2026/01)</label>
                  <input
                    type="text"
                    value={editMeetingData.meetingNo}
                    onChange={(e) => setEditMeetingData({ ...editMeetingData, meetingNo: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Toplantı Tarihi</label>
                  <input
                    type="date"
                    value={editMeetingData.date}
                    onChange={(e) => setEditMeetingData({ ...editMeetingData, date: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                    <Wallet size={15} className="text-primary-600" />
                    <span>Harcanabilir Vakıf Bütçesi Tutarı (TL)</span>
                  </label>
                  <input
                    type="number"
                    value={editMeetingData.budgetTL}
                    onChange={(e) => setEditMeetingData({ ...editMeetingData, budgetTL: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 font-black text-slate-900 dark:text-slate-100"
                    placeholder="Örn: 250000"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Toplantı boyunca onaylanacak veya planlanacak tüm yardım tutarlarının üst sınırı.</p>
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-slate-300 mb-1">Açıklama</label>
                  <textarea
                    value={editMeetingData.description}
                    onChange={(e) => setEditMeetingData({ ...editMeetingData, description: e.target.value })}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-slate-50 dark:bg-slate-900 min-h-[70px]"
                  />
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-900 px-6 py-4 flex justify-end gap-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  onClick={() => setEditMeetingModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:bg-slate-900"
                >
                  İptal
                </button>
                <button
                  onClick={handleSaveEditMeeting}
                  className="px-5 py-2.5 rounded-xl font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-900/20 active:scale-95 transition-all"
                >
                  Guncelle ve Kaydet
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
    </SidebarLayout>
  );
}
