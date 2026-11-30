/**
 * แอปดึงราคาจริงจาก Yahoo Finance (ต้องต่อเน็ต) + เก็บข้อมูลในเครื่อง (SQLite)
 * ฐานข้อมูล + เครื่องยนต์เตือน + วิเคราะห์ อยู่ในแอปทั้งหมด
 */
export const APP_VERSION = "2.2.7";

/** Optional HTTPS origin of the server-side Groq proxy. Keep GROQ_API_KEY off the device. */
const DEFAULT_GROQ_PROXY_URL = "https://app-msc-noti-groq-proxy.vercel.app";
export const GROQ_PROXY_URL = (process.env.EXPO_PUBLIC_GROQ_PROXY_URL ?? DEFAULT_GROQ_PROXY_URL)
  .trim()
  .replace(/\/+$/, "");
