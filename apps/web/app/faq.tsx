import * as React from 'react';
import { ScrollView, View, Text, StyleSheet } from 'react-native';
import { Colors } from '@shared/ui/colors';

const faqs = [
  {
    q: 'How do I upload my first photo?',
    a: 'Naviagate to the "Pets" page and click the "Add Pet" button. From there, you can select a photo of your pet from your device and upload it to our platform. Click "Generate Cartoon" to start the transformation process. It usually takes about 20-30 seconds to cartoonize a pet photo but might take a bit longer during peak hours. Save your photo and browse the available merchandise in the store!',
  },
  {
    q: 'How do returns work?',
    a: 'Returns are available for 30 days after delivery. Start a return from your order receipt, choose the items, upload photos, and we’ll generate a prepaid shipping label. Package your order and drop it off with the carrier. Once the order is received we will inspect it and then process your refund within 5-7 business days as long as the product is in the original condition.',
  },
  {
    q: 'What’s the content policy?',
    a: 'Only upload images you own the rights to. No harmful, hateful, or illegal content. We may reject or cancel orders that violate this policy. Please be extra careful not to include any copyrighted material, trademarks, or logos in your photos.',
  },
  {
    q: 'How are the images made?',
    a: 'Your pet photos are transformed with our AI cartoonizer. Mockups shown in the store are previews of the final product.',
  },
  {
    q: 'How long does it take to create an image?',
    a: 'It takes about 20-30 seconds to cartoonize a pet photo. During peak times it may take longer. Sit tight and wait for the magic to happen!',
  },
  {
    q: 'How long does it take for products to ship?',
    a: 'Most products ship within 3-7 business days and are typically delivered within 7-15 business days. However, during busy periods like holidays, it may take longer. You can track your order by logging into your account and viewing your order history on the profile page.',
  },
  {
    q: 'How do I get help?',
    a: 'Send us an email at support@example.com. We typically respond within 24-48 hours.',
  },
];

export default function FAQScreen() {
  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Text style={styles.title}>FAQ</Text>
      <Text style={styles.subtitle}>Answers to common questions about returns, content, and support.</Text>
      <View style={styles.card}>
        {faqs.map((item, idx) => (
          <View key={item.q} style={[styles.entry, idx < faqs.length - 1 && styles.entryDivider]}>
            <Text style={styles.question}>{item.q}</Text>
            <Text style={styles.answer}>{item.a}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: {
    padding: 24,
    paddingBottom: 48,
    gap: 12,
  },
  title: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.text,
  },
  subtitle: {
    color: Colors.dim,
    marginBottom: 12,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    padding: 16,
  },
  entry: {
    paddingVertical: 12,
  },
  entryDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e7eb',
  },
  question: {
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 6,
  },
  answer: {
    color: Colors.dim,
    lineHeight: 20,
  },
});
