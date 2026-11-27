import { redirect } from 'next/navigation';
export default function VotesRedirect() {
  redirect('/legislativo?casa=camara&view=votacoes');
}
