import { redirect } from 'next/navigation';
export default function DiscursosRedirect() {
  redirect('/legislativo?casa=camara&view=pronunciamentos');
}
