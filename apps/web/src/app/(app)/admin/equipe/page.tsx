import { redirect } from 'next/navigation';

export default function AdminEquipeLegacyRedirect() {
  redirect('/configuracoes?tab=equipe');
}
