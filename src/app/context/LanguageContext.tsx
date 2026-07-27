"use client";

import React, { createContext, useContext, useState, useEffect } from "react";

type Language = "en" | "km";

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: any) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguage] = useState<Language>("km");

  useEffect(() => {
    const savedLang = localStorage.getItem("app_language") as Language;
    if (savedLang && (savedLang === "en" || savedLang === "km")) {
      setLanguage(savedLang);
    } else {
      setLanguage("km");
      localStorage.setItem("app_language", "km");
    }
  }, []);

  const handleSetLanguage = (lang: Language) => {
    setLanguage(lang);
    localStorage.setItem("app_language", lang);
  };

  const translations = {
    en: {
      "Registration Date": "Registration Date",
      "New Record": "New Record",
      "Columns": "Columns",
      "Toggle Columns": "Toggle Columns",
      "Approved": "Approved",
      "Synced": "Synced",
      "Sync": "Sync",
      "Syncing...": "Syncing...",
      "Approve (Manager)": "Approve (Manager)",
      "Approve (NCHAD)": "Approve (NCHAD)",
      "Approving...": "Approving...",
      "Reject": "Reject",
      "Reject Reason": "Reject Reason",
      "Confirm Reject": "Confirm Reject",
      "Enter reject reason...": "Enter reject reason...",
      "Pending": "Pending",
      "Actions": "Actions",
      "An unexpected error occurred.": "An unexpected error occurred.",
      "Failed to approve. You might not have permission.": "Failed to approve. You might not have permission.",
      "Failed to delete.": "Failed to delete.",
      "Loading records...": "Loading records...",
      "Loading...": "Loading...",
      "Data": "Data",
      "Validation Errors": "Validation Errors",
      "The following errors were returned by DHIS2 during sync:": "The following errors were returned by DHIS2 during sync:",
      "Close": "Close",
      "Confirm Deletion": "Confirm Deletion",
      "Are you sure you want to delete this submission? This action cannot be undone.": "Are you sure you want to delete this submission? This action cannot be undone.",
      "Are you sure you want to delete this event? Only unsynced events can be deleted.": "Are you sure you want to delete this event? Only unsynced events can be deleted.",
      "Cancel": "Cancel",
      "Delete": "Delete",
      "Deleting...": "Deleting...",
      "Search records...": "Search UUIC, SMH, name...",
      "Review": "Review",
      "Browse": "Browse",
      "Needs you": "Needs you",
      "View queue": "View queue",
      "Approve selected": "Approve selected",
      "Reject selected": "Reject selected",
      "Selected": "Selected",
      "empty.mine": "Nothing needs your action right now.",
      "empty.draft": "No draft records. Create a new record to start.",
      "empty.manager": "No records waiting for Manager approval.",
      "empty.nchad": "No records waiting for NCHAD approval.",
      "empty.rejected": "No rejected records.",
      "empty.synced": "No synced records yet.",
      "empty.all": "No records found for this context. Click \"New Record\" to create one.",
      "Keyboard hint": "J/K move · Enter open · Space select"
    },
    km: {
      "Registration Date": "កាលបរិច្ឆេទចុះឈ្មោះ",
      "New Record": "បង្កើតថ្មី",
      "Columns": "ជួរឈរ",
      "Toggle Columns": "បិទ/បើក ជួរឈរ",
      "Approved": "បានអនុម័ត",
      "Synced": "បានសមកាល",
      "Sync": "សមកាលកម្ម",
      "Syncing...": "កំពុងសមកាលកម្ម...",
      "Approve (Manager)": "អនុម័ត (Manager)",
      "Approve (NCHAD)": "អនុម័ត (NCHAD)",
      "Approving...": "កំពុងអនុម័ត...",
      "Reject": "បដិសេធ",
      "Reject Reason": "មូលហេតុបដិសេធ",
      "Confirm Reject": "បញ្ជាក់ការបដិសេធ",
      "Enter reject reason...": "បញ្ចូលមូលហេតុបដិសេធ...",
      "Pending": "កំពុងរង់ចាំ",
      "Actions": "សកម្មភាព",
      "An unexpected error occurred.": "មានបញ្ហាមិនរំពឹងទុក។",
      "Failed to approve. You might not have permission.": "បរាជ័យក្នុងការអនុម័ត។ អ្នកប្រហែលជាមិនមានសិទ្ធិ។",
      "Failed to delete.": "បរាជ័យក្នុងការលុប។",
      "Loading records...": "កំពុងផ្ទុកទិន្នន័យ...",
      "Loading...": "កំពុងផ្ទុក...",
      "Data": "ទិន្នន័យ",
      "Validation Errors": "កំហុសក្នុងការផ្ទៀងផ្ទាត់ទិន្នន័យ",
      "The following errors were returned by DHIS2 during sync:": "កំហុសខាងក្រោមត្រូវបានឆ្លើយតបមកពីប្រព័ន្ធ DHIS2 ក្នុងពេលធ្វើសមកាលកម្ម ៖",
      "Close": "បិទ",
      "Confirm Deletion": "បញ្ជាក់ការលុប",
      "Are you sure you want to delete this submission? This action cannot be undone.": "តើអ្នកពិតជាចង់លុបទិន្នន័យនេះមែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។",
      "Are you sure you want to delete this event? Only unsynced events can be deleted.": "តើអ្នកពិតជាចង់លុបព្រឹត្តិការណ៍នេះមែនទេ? លុបបានតែព្រឹត្តិការណ៍ដែលមិនទាន់សមកាលកម្ម។",
      "Cancel": "បោះបង់",
      "Delete": "លុប",
      "Deleting...": "កំពុងលុប...",
      "Search records...": "ស្វែងរក UUIC, SMH, ឈ្មោះ...",
      "Review": "ពិនិត្យ",
      "Browse": "រកមើល",
      "Needs you": "ត្រូវការអ្នក",
      "View queue": "មើលជួរ",
      "Approve selected": "អនុម័តដែលបានជ្រើស",
      "Reject selected": "បដិសេធដែលបានជ្រើស",
      "Selected": "បានជ្រើស",
      "empty.mine": "មិនមានកំណត់ត្រាដែលត្រូវការសកម្មភាពពីអ្នកទេ។",
      "empty.draft": "មិនមានសេចក្តីព្រាងទេ។ បង្កើតកំណត់ត្រាថ្មីដើម្បីចាប់ផ្តើម។",
      "empty.manager": "មិនមានកំណត់ត្រារង់ចាំការអនុម័ត Manager ទេ។",
      "empty.nchad": "មិនមានកំណត់ត្រារង់ចាំការអនុម័ត NCHAD ទេ។",
      "empty.rejected": "មិនមានកំណត់ត្រាដែលត្រូវបានបដិសេធទេ។",
      "empty.synced": "មិនទាន់មានកំណត់ត្រាដែលបានសមកាលកម្មទេ។",
      "empty.all": "មិនមានកំណត់ត្រាសម្រាប់បរិបទនេះទេ។ ចុច \"បង្កើតថ្មី\" ដើម្បីបង្កើត។",
      "Keyboard hint": "J/K ផ្លាស់ទី · Enter បើក · Space ជ្រើស"

    }
  };

  const t = (key: keyof typeof translations.en) => {
    return translations[language][key] || key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage: handleSetLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (context === undefined) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
}
