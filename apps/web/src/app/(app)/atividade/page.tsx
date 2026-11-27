import { redirect } from 'next/navigation';
export default function AtividadeRedirect() {
  redirect('/legislativo?casa=camara');
}
