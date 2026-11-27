import { redirect } from 'next/navigation';
export default function FrentesRedirect() {
  redirect('/legislativo?casa=camara&view=comissoes');
}
