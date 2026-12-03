import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import th from "./locales/th.json";
import en from "./locales/en.json";

// ภาษาเริ่มต้นเป็น th (สเปก §2.5) ข้อความทั้งหมดต้องผ่าน t() ห้ามเขียนไทยตรงๆ ใน JSX
void i18n.use(initReactI18next).init({
  lng: "th",
  fallbackLng: "th",
  resources: {
    th: { translation: th },
    en: { translation: en },
  },
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
