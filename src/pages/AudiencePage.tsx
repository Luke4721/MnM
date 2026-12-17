import React from 'react';
import { useParams, Link, Navigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { usePackages } from '../context/PackagesProvider';
import { PageTransition } from '../components/PageTransition';
import { PackageCard } from '../components/PackageCard';
import { useSeo } from '../lib/useSeo';
import audiences from '../data/audience_pages.json';

const View: React.FC<{ page: (typeof audiences)[number] }> = ({ page }) => {
  const { packages } = usePackages();
  const picks = page.packages
    .map((slug) => packages.find((p) => (p.slug || p.id) === slug))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  useSeo({
    title: page.title,
    description: page.description,
    canonicalPath: `/for/${page.slug}`,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: page.faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    },
  });

  return (
    <PageTransition>
      <div className="pt-36 pb-24 min-h-screen bg-gray-50 dark:bg-black w-full relative z-10">
        <div className="max-w-7xl mx-auto px-6 md:px-12">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h1 className="text-4xl md:text-6xl font-extrabold text-gray-900 dark:text-white mb-6">{page.h1}</h1>
            <p className="text-lg md:text-xl text-gray-600 dark:text-gray-400">{page.answer}</p>
            <div className="w-20 h-1 bg-[#FF9933] mx-auto mt-8" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 mb-20">
            {picks.map((pkg, index) => (
              <PackageCard key={pkg.id} pkg={pkg} index={index} />
            ))}
          </div>

          <div className="max-w-3xl mx-auto">
            <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-8">Common questions</h2>
            {page.faqs.map((f) => (
              <div key={f.q} className="mb-8">
                <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{f.q}</h3>
                <p className="text-gray-600 dark:text-gray-400">{f.a}</p>
              </div>
            ))}
            <Link to="/contact" className="inline-flex items-center gap-2 px-8 py-4 rounded-full bg-[#FF9933] text-white font-bold tracking-widest text-sm">
              PLAN MY TRIP <ArrowRight size={18} />
            </Link>
          </div>
        </div>
      </div>
    </PageTransition>
  );
};

export const AudiencePage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const page = audiences.find((a) => a.slug === slug);
  return page ? <View key={page.slug} page={page} /> : <Navigate to="/packages" replace />;
};
