// Eski adres (NexaDent satış sayfası) → Siman üyelik iptal/iade koşulları.
// Dışarıdaki bağlantılar kırılmasın diye rota korunur.
import { Redirect } from 'expo-router';

export default function TeslimatIadeRedirect() {
  return <Redirect href={'/legal/iptal-iade' as any} />;
}
