import { redirect } from 'next/navigation';
export default function ComissoesRedirect() {
  redirect('/legislativo?casa=camara&view=comissoes');
}
