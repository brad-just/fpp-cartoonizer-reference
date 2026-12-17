import * as React from 'react';
import { View, Text, Image, StyleSheet, Pressable, TouchableOpacity, useWindowDimensions, ScrollView, TextInput } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { Colors } from '@shared/ui/colors';
import { useCart } from '@shared/stores/cart';
import { subscribeToEmailList } from '@shared/lib/emailListApi';

const NAV_LINKS = [
  { label: 'Pets', href: '/pets' },
  { label: 'Gallery', href: '/gallery' },
  { label: 'Discover', href: '/articles' },
  { label: 'Store', href: '/store' },
  { label: 'Cart', href: '/cart' },
  { label: 'Profile', href: '/profile' },
] as const;

const PRODUCT_LINKS = [
  { label: 'Stickers', href: '/products/stickers' },
  { label: 'Framed Prints', href: '/products/prints' },
  { label: 'Posters', href: '/products/posters' },
  { label: 'T-Shirts', href: '/products/tshirts' },
] as const;

type Props = {
  children: React.ReactNode;
};

export function WebAppShell({ children }: Props) {
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const router = useRouter();
  const { count } = useCart();
  const isMobile = width < 768;
  const isNarrowEmail = width < 520;
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [productsDropdownOpen, setProductsDropdownOpen] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [submitted, setSubmitted] = React.useState(false);
  const [emailSubmitting, setEmailSubmitting] = React.useState(false);
  const [emailError, setEmailError] = React.useState<string | null>(null);
  const [footerCollapsed, setFooterCollapsed] = React.useState(false);
  const scrollViewRef = React.useRef<ScrollView>(null);

  // Scroll to top on navigation
  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
    scrollViewRef.current?.scrollTo({ y: 0, animated: false });
  }, [pathname]);

  // Close dropdown when pathname changes (i.e., navigation happened)
  React.useEffect(() => {
    setProductsDropdownOpen(false);
  }, [pathname]);

  const handleEmailSubmit = async () => {
    const value = email.trim();
    if (!value || !value.includes('@')) {
      setEmailError('Enter a valid email address.');
      setSubmitted(false);
      return;
    }
    setEmailError(null);
    setSubmitted(false);
    setEmailSubmitting(true);
    try {
      await subscribeToEmailList(value, 'web-landing');
      setSubmitted(true);
      setEmail('');
    } catch (err: any) {
      setEmailError(err?.message || 'Unable to save your email right now.');
    } finally {
      setEmailSubmitting(false);
    }
  };
  const footerBrand = (
    <View style={[styles.footerBrandRow, isMobile && styles.footerBrandRowMobile]}>
      <Image source={require('../../assets/icon.jpg')} style={[styles.footerLogo, isMobile && styles.footerLogoMobile]} />
      <View>
        <Text style={[styles.footerBrand, isMobile && styles.footerBrandMobile]}>Furrywise</Text>
        <Text style={[styles.footerTagline, isMobile && styles.footerTaglineMobile]}>Custom pet cartoon shop.</Text>
      </View>
    </View>
  );

  const footerEmail = (
    <View style={[styles.footerEmailSection, isMobile && styles.footerEmailSectionMobile]}>
      <Text style={[styles.footerEmailTitle, isMobile && styles.footerEmailTitleMobile]}>
        Sign up for our email newsletter to receive product updates
      </Text>
      <View style={[styles.footerEmailRow, (isNarrowEmail || isMobile) && styles.footerEmailRowStacked]}>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor="#9CA3AF"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.footerEmailInput, (isNarrowEmail || isMobile) && styles.footerEmailInputStacked]}
        />
        <TouchableOpacity
          style={[
            styles.footerEmailButton,
            (isNarrowEmail || isMobile) && styles.footerEmailButtonStacked,
            emailSubmitting && styles.footerEmailButtonDisabled,
          ]}
          onPress={handleEmailSubmit}
          disabled={emailSubmitting}
        >
          <Text style={styles.footerEmailButtonText}>{emailSubmitting ? 'Sending...' : 'Sign Up'}</Text>
        </TouchableOpacity>
      </View>
      {emailError ? <Text style={styles.footerEmailError}>{emailError}</Text> : null}
      {submitted && !emailError ? <Text style={styles.footerEmailSuccess}>Thanks! You&apos;re on the list.</Text> : null}
    </View>
  );

  const footer = isMobile ? (
    footerCollapsed ? (
      <TouchableOpacity
        style={styles.footerCollapsed}
        onPress={() => setFooterCollapsed(false)}
        activeOpacity={0.8}
      >
        <View style={styles.footerCollapsedContent}>
          <Image source={require('../../assets/icon.jpg')} style={styles.footerCollapsedLogo} />
          <Text style={styles.footerCollapsedText}>Furrywise</Text>
          <View style={styles.footerExpandIcon}>
            <Text style={styles.footerExpandIconText}>▲</Text>
          </View>
        </View>
      </TouchableOpacity>
    ) : (
      <View style={styles.footerMobile}>
        <TouchableOpacity
          style={styles.footerCollapseButton}
          onPress={() => setFooterCollapsed(true)}
          activeOpacity={0.7}
        >
          <Text style={styles.footerCollapseButtonText}>▼ Collapse</Text>
        </TouchableOpacity>
        <View style={styles.footerMobileSection}>
          {footerBrand}
          {footerEmail}
        </View>
        <View style={[styles.footerMobileSection, styles.footerMobileSectionSpacing]}>
          <Text style={[styles.footerHeading, styles.footerHeadingMobile]}>Quick Links</Text>
          <Pressable onPress={() => handleNav('/faq')}>
            <Text style={[styles.footerLink, styles.footerTextMobile]}>Frequently Asked Questions</Text>
          </Pressable>
          <Pressable onPress={() => handleNav('/privacypolicy')}>
            <Text style={[styles.footerLink, styles.footerTextMobile]}>Privacy Policy</Text>
          </Pressable>
          <Pressable onPress={() => handleNav('/termsofservice')}>
            <Text style={[styles.footerLink, styles.footerTextMobile]}>Terms of Service</Text>
          </Pressable>
        </View>
        <View style={[styles.footerMobileSection, styles.footerMobileSectionSpacing]}>
          <Text style={[styles.footerHeading, styles.footerHeadingMobile]}>Contact</Text>
          <Text style={[styles.footerText, styles.footerTextMobile]}>support@example.com</Text>
        </View>
      </View>
    )
  ) : (
    <View style={styles.footer}>
      <View style={styles.footerLeft}>
        {footerBrand}
        {footerEmail}
      </View>
      <View style={styles.footerMiddle}>
        <Text style={styles.footerHeading}>Quick Links</Text>
        <Pressable onPress={() => handleNav('/faq')}>
          <Text style={styles.footerLink}>Frequently Asked Questions</Text>
        </Pressable>
        <Pressable onPress={() => handleNav('/privacypolicy')}>
          <Text style={styles.footerLink}>Privacy Policy</Text>
        </Pressable>
        <Pressable onPress={() => handleNav('/termsofservice')}>
          <Text style={styles.footerLink}>Terms of Service</Text>
        </Pressable>
      </View>
      <View style={styles.footerRight}>
        <Text style={styles.footerHeading}>Contact</Text>
        <Text style={styles.footerText}>support@example.com</Text>
      </View>
    </View>
  );

  const content = React.useMemo(() => {
    if (!footer) return children;
    const contentShellStyle = [styles.pageContent, isMobile && styles.pageContentMobile];
    if (React.isValidElement(children) && children.type === ScrollView) {
      const contentContainerStyle = (children.props as any).contentContainerStyle;
      return React.cloneElement(children as any, {
        ref: scrollViewRef,
        contentContainerStyle: styles.scrollContainer,
        children: (
          <View style={styles.scrollContent}>
            <View style={[contentShellStyle, contentContainerStyle]}>{(children.props as any).children}</View>
            {footer}
          </View>
        ),
      });
    }
    return (
      <ScrollView ref={scrollViewRef} contentContainerStyle={styles.scrollContainer}>
        <View style={styles.scrollContent}>
          <View style={contentShellStyle}>{children}</View>
          {footer}
        </View>
      </ScrollView>
    );
  }, [children, footer, isMobile]);

  const handleNav = (href: string) => {
    router.push(href);
    setMenuOpen(false);
  };

  const renderNavLinks = (mobile?: boolean) => {
    const productsActive = pathname?.startsWith('/products');

    const productsDropdown = mobile ? (
      // Mobile: inline expandable
      <View style={styles.dropdownContainerMobile}>
        <Pressable
          style={[styles.navBtn, productsActive && styles.navBtnActive, styles.navBtnMobile]}
          onPress={() => setProductsDropdownOpen((open) => !open)}
        >
          <View style={styles.navInner}>
            <Text style={[styles.navText, productsActive && styles.navTextActive, styles.navTextMobile]}>
              Products
            </Text>
            <Text style={[styles.dropdownArrow, productsActive && styles.dropdownArrowActive]}>
              {productsDropdownOpen ? '▲' : '▼'}
            </Text>
          </View>
        </Pressable>
        {productsDropdownOpen && (
          <View style={styles.dropdownMenuMobile}>
            {PRODUCT_LINKS.map((link) => {
              const linkActive = pathname === link.href;
              return (
                <Pressable
                  key={link.href}
                  style={[styles.dropdownItemMobile, linkActive && styles.dropdownItemActive]}
                  onPress={() => {
                    handleNav(link.href);
                    setProductsDropdownOpen(false);
                  }}
                >
                  <Text style={[styles.dropdownItemText, linkActive && styles.dropdownItemTextActive]}>
                    {link.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    ) : (
      // Desktop: click-to-toggle dropdown that overlays content
      <View style={styles.dropdownContainer}>
        <Pressable
          style={[styles.navBtn, productsActive && styles.navBtnActive]}
          onPress={() => setProductsDropdownOpen((open) => !open)}
        >
          <View style={styles.navInner}>
            <Text style={[styles.navText, productsActive && styles.navTextActive]}>
              Products
            </Text>
            <Text style={[styles.dropdownArrow, productsActive && styles.dropdownArrowActive]}>
              {productsDropdownOpen ? '▲' : '▼'}
            </Text>
          </View>
        </Pressable>
        {productsDropdownOpen && (
          <View style={styles.dropdownMenu}>
            {PRODUCT_LINKS.map((link, index) => {
              const linkActive = pathname === link.href;
              const isFirst = index === 0;
              const isLast = index === PRODUCT_LINKS.length - 1;
              return (
                <Pressable
                  key={link.href}
                  style={[
                    styles.dropdownItem,
                    linkActive && styles.dropdownItemActive,
                    isFirst && styles.dropdownItemFirst,
                    isLast && styles.dropdownItemLast,
                  ]}
                  onPress={() => handleNav(link.href)}
                >
                  <Text style={[styles.dropdownItemText, linkActive && styles.dropdownItemTextActive]}>
                    {link.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    );

    return (
      <View style={[styles.navRow, mobile && styles.navRowMobile]}>
        {productsDropdown}

        {/* Other Nav Links */}
        {NAV_LINKS.map((link) => {
          const active = (pathname ?? '/') === link.href || pathname?.startsWith(link.href + '/');
          const showBadge = link.label === 'Cart' && count > 0;
          return (
            <Pressable
              key={link.href}
              style={[styles.navBtn, active && styles.navBtnActive, mobile && styles.navBtnMobile]}
              onPress={() => handleNav(link.href)}
            >
              <View style={styles.navInner}>
                <Text style={[styles.navText, active && styles.navTextActive, mobile && styles.navTextMobile]}>
                  {link.label}
                </Text>
                {showBadge ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{count}</Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <View style={[styles.header, isMobile && styles.headerMobile]}>
        <Pressable style={styles.brandRow} onPress={() => router.push('/')}>
          <Image source={require('../../assets/icon.jpg')} style={[styles.brandLogo, isMobile && styles.brandLogoMobile]} />
          <Text style={[styles.brandText, isMobile && styles.brandTextMobile]}>Furrywise</Text>
        </Pressable>
        {isMobile ? (
          <TouchableOpacity style={styles.menuBtn} onPress={() => setMenuOpen((open) => !open)}>
            <View style={styles.hamburger}>
              <View style={[styles.hamburgerLine, menuOpen && styles.hamburgerLineActive]} />
              <View style={[styles.hamburgerLine, menuOpen && styles.hamburgerLineActive]} />
              <View style={[styles.hamburgerLine, menuOpen && styles.hamburgerLineActive]} />
            </View>
            {count > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{count}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ) : (
          renderNavLinks()
        )}
      </View>
      {isMobile && menuOpen ? <View style={styles.mobileMenu}>{renderNavLinks(true)}</View> : null}
      <View style={[styles.contentWrap, isMobile && styles.contentWrapMobile]}>
        <View style={styles.contentInner}>{content}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#F2F5FA',
  },
  header: {
    width: '100%',
    paddingHorizontal: 32,
    paddingVertical: 20,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e7eb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 100,
    position: 'relative',
  },
  headerMobile: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandLogo: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 12,
  },
  brandLogoMobile: {
    width: 32,
    height: 32,
    marginRight: 8,
  },
  brandText: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.text,
  },
  brandTextMobile: {
    fontSize: 18,
  },
  navRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    zIndex: 1000,
  },
  navRowMobile: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: 8,
  },
  navBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    marginRight: 12,
    marginBottom: 8,
  },
  navBtnMobile: {
    marginRight: 0,
    marginBottom: 0,
    paddingVertical: 10,
  },
  navBtnActive: {
    backgroundColor: Colors.primary,
  },
  navInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  navText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
  },
  navTextMobile: {
    fontSize: 16,
  },
  navTextActive: {
    color: '#fff',
  },
  badge: {
    minWidth: 18,
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  contentWrap: {
    flex: 1,
  },
  contentWrapMobile: {
  },
  contentInner: {
    width: '100%',
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
  },
  scrollContent: {
    minHeight: '100%',
    justifyContent: 'space-between',
  },
  pageContent: {
    paddingHorizontal: 32,
    paddingVertical: 32,
    flexShrink: 0,
  },
  pageContentMobile: {
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  footer: {
    paddingHorizontal: 28,
    paddingVertical: 20,
    backgroundColor: '#0f172a',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexShrink: 0,
    width: '100%',
    alignSelf: 'stretch',
  },
  footerMobile: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    backgroundColor: '#0f172a',
    alignItems: 'stretch',
    gap: 12,
  },
  footerMobileSection: {
    width: '100%',
    alignItems: 'center',
  },
  footerMobileSectionSpacing: {
    marginTop: 6,
  },
  footerLeft: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 12,
  },
  footerBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerBrandRowMobile: {
    flexDirection: 'column',
    alignItems: 'center',
  },
  footerLogo: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 12,
  },
  footerLogoMobile: {
    width: 32,
    height: 32,
    marginRight: 0,
    marginBottom: 6,
  },
  footerBrand: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  footerBrandMobile: {
    textAlign: 'center',
    fontSize: 15,
  },
  footerTagline: {
    color: '#cbd5f5',
  },
  footerTaglineMobile: {
    textAlign: 'center',
    fontSize: 12,
  },
  footerRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  footerMiddle: {
    flexShrink: 0,
    alignItems: 'center',
  },
  footerHeading: {
    color: '#fff',
    fontWeight: '700',
    marginBottom: 4,
  },
  footerHeadingMobile: {
    textAlign: 'center',
    fontSize: 13,
  },
  footerText: {
    color: '#cbd5f5',
  },
  footerEmailSection: {
    marginTop: 15,
    width: '100%',
    maxWidth: 360,
  },
  footerEmailSectionMobile: {
    alignItems: 'center',
    maxWidth: '100%',
  },
  footerEmailTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  footerEmailTitleMobile: {
    textAlign: 'center',
  },
  footerEmailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
  footerEmailRowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    width: '100%',
  },
  footerEmailInput: {
    flex: 1,
    minWidth: 200,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#cbd5f5',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fff',
    color: '#0f172a',
  },
  footerEmailInputStacked: {
    width: '100%',
  },
  footerEmailButton: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: Colors.primary,
  },
  footerEmailButtonStacked: {
    width: '100%',
    alignItems: 'center',
  },
  footerEmailButtonDisabled: {
    opacity: 0.7,
  },
  footerEmailButtonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  footerEmailError: {
    color: '#fca5a5',
    fontWeight: '600',
    fontSize: 12,
    marginTop: 6,
  },
  footerEmailSuccess: {
    color: '#86efac',
    fontWeight: '600',
    fontSize: 12,
    marginTop: 6,
  },
  footerLink: {
    color: '#cbd5f5',
    textDecorationLine: 'underline',
  },
  footerTextMobile: {
    textAlign: 'center',
    fontSize: 12,
  },
  menuBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#f1f5f9',
  },
  mobileMenu: {
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e7eb',
  },
  hamburger: {
    height: 16,
    justifyContent: 'space-between',
  },
  hamburgerLine: {
    width: 20,
    height: 2,
    borderRadius: 2,
    backgroundColor: Colors.text,
  },
  hamburgerLineActive: {
    backgroundColor: Colors.primary,
  },
  footerCollapsed: {
    width: '100%',
    backgroundColor: '#0f172a',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  footerCollapsedContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  footerCollapsedLogo: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  footerCollapsedText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },
  footerExpandIcon: {
    marginLeft: 8,
  },
  footerExpandIconText: {
    color: '#cbd5f5',
    fontSize: 12,
  },
  footerCollapseButton: {
    alignSelf: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginBottom: 12,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  footerCollapseButtonText: {
    color: '#cbd5f5',
    fontSize: 12,
    fontWeight: '600',
  },
  dropdownContainer: {
    position: 'relative',
    marginRight: 12,
    marginBottom: 8,
    zIndex: 1001,
  },
  dropdownContainerMobile: {
    width: '100%',
  },
  dropdownArrow: {
    fontSize: 8,
    color: Colors.dim,
    marginLeft: 4,
  },
  dropdownArrowActive: {
    color: '#fff',
  },
  dropdownMenu: {
    position: 'absolute',
    top: '100%',
    left: 0,
    marginTop: 4,
    minWidth: 160,
    zIndex: 1000,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e7eb',
    shadowColor: '#0f172a',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  dropdownMenuMobile: {
    marginTop: 4,
    marginLeft: 16,
    gap: 4,
  },
  dropdownItem: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    width: '100%',
  },
  dropdownItemFirst: {
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  dropdownItemLast: {
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  dropdownItemMobile: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  dropdownItemActive: {
    backgroundColor: Colors.primary,
  },
  dropdownItemText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.text,
  },
  dropdownItemTextActive: {
    color: '#fff',
  },
});
