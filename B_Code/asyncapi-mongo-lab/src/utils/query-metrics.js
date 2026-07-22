/**
 * Query Performance Metrics Module
 * 
 * Tracks and reports on query execution performance
 * Useful for identifying slow queries and optimization opportunities
 * 
 * Features:
 * - Track query execution times
 * - Calculate statistics (avg, min, max, p95, p99)
 * - Identify slow queries
 * - Report on index usage
 */

class QueryMetrics {
  constructor() {
    this.queries = [];
    this.slowQueryThreshold = 1000; // 1 second
  }

  /**
   * Record a query execution
   */
  record(queryInfo) {
    const metric = {
      timestamp: new Date(),
      query: queryInfo.query,
      collection: queryInfo.collection,
      executionTime: queryInfo.executionTime,
      pipelineStages: queryInfo.pipelineStages || 0,
      resultCount: queryInfo.resultCount || 0,
      usedIndex: queryInfo.usedIndex || false,
      ...queryInfo,
    };
    
    this.queries.push(metric);
    
    // Log slow queries immediately
    if (metric.executionTime > this.slowQueryThreshold) {
      console.warn(`⚠️  Slow Query (${metric.executionTime}ms): ${metric.query.substring(0, 100)}...`);
    }
    
    return metric;
  }

  /**
   * Get all recorded queries
   */
  getAll() {
    return this.queries;
  }

  /**
   * Get slow queries (above threshold)
   */
  getSlowQueries(threshold = this.slowQueryThreshold) {
    return this.queries.filter(q => q.executionTime > threshold);
  }

  /**
   * Get queries for a specific collection
   */
  getByCollection(collectionName) {
    return this.queries.filter(q => q.collection === collectionName);
  }

  /**
   * Calculate statistics for all queries
   */
  getStatistics() {
    if (this.queries.length === 0) {
      return {
        count: 0,
        avgTime: 0,
        minTime: 0,
        maxTime: 0,
        p50: 0,
        p95: 0,
        p99: 0,
        totalTime: 0,
        slowQueries: 0,
      };
    }

    const times = this.queries.map(q => q.executionTime).sort((a, b) => a - b);
    const totalTime = times.reduce((sum, t) => sum + t, 0);
    
    return {
      count: this.queries.length,
      avgTime: Math.round(totalTime / this.queries.length),
      minTime: times[0],
      maxTime: times[times.length - 1],
      p50: this.percentile(times, 50),
      p95: this.percentile(times, 95),
      p99: this.percentile(times, 99),
      totalTime,
      slowQueries: this.getSlowQueries().length,
      indexUsage: this.queries.filter(q => q.usedIndex).length,
      indexUsagePercent: Math.round((this.queries.filter(q => q.usedIndex).length / this.queries.length) * 100),
    };
  }

  /**
   * Calculate statistics by collection
   */
  getStatisticsByCollection() {
    const collections = [...new Set(this.queries.map(q => q.collection))];
    
    const stats = {};
    for (const collection of collections) {
      const queries = this.getByCollection(collection);
      const times = queries.map(q => q.executionTime).sort((a, b) => a - b);
      const totalTime = times.reduce((sum, t) => sum + t, 0);
      
      stats[collection] = {
        count: queries.length,
        avgTime: Math.round(totalTime / queries.length),
        minTime: times[0],
        maxTime: times[times.length - 1],
        p95: this.percentile(times, 95),
        slowQueries: queries.filter(q => q.executionTime > this.slowQueryThreshold).length,
      };
    }
    
    return stats;
  }

  /**
   * Calculate percentile from sorted array
   */
  percentile(sortedArray, p) {
    if (sortedArray.length === 0) return 0;
    const index = Math.ceil((p / 100) * sortedArray.length) - 1;
    return sortedArray[Math.max(0, index)];
  }

  /**
   * Get top N slowest queries
   */
  getSlowest(n = 10) {
    return [...this.queries]
      .sort((a, b) => b.executionTime - a.executionTime)
      .slice(0, n);
  }

  /**
   * Generate performance report
   */
  generateReport() {
    const stats = this.getStatistics();
    const byCollection = this.getStatisticsByCollection();
    const slowest = this.getSlowest(5);
    
    const report = {
      summary: stats,
      byCollection,
      slowestQueries: slowest.map(q => ({
        query: q.query.substring(0, 100) + (q.query.length > 100 ? '...' : ''),
        collection: q.collection,
        executionTime: q.executionTime,
        resultCount: q.resultCount,
        timestamp: q.timestamp,
      })),
      recommendations: this.getRecommendations(stats, byCollection),
    };
    
    return report;
  }

  /**
   * Get optimization recommendations based on metrics
   */
  getRecommendations(stats, byCollection) {
    const recommendations = [];
    
    // Check for slow queries
    if (stats.slowQueries > stats.count * 0.1) {
      recommendations.push({
        type: 'warning',
        message: `${stats.slowQueries} slow queries detected (>${this.slowQueryThreshold}ms). Consider adding indexes or optimizing query patterns.`,
      });
    }
    
    // Check for low index usage
    if (stats.indexUsagePercent < 50 && stats.count > 10) {
      recommendations.push({
        type: 'info',
        message: `Only ${stats.indexUsagePercent}% of queries used indexes. Run 'npm run setup-indexes' to create recommended indexes.`,
      });
    }
    
    // Check for high p95/p99 times
    if (stats.p95 > 500) {
      recommendations.push({
        type: 'warning',
        message: `95th percentile query time is ${stats.p95}ms. Review pipeline complexity and add indexes.`,
      });
    }
    
    // Check collection-specific issues
    for (const [collection, collStats] of Object.entries(byCollection)) {
      if (collStats.avgTime > 200) {
        recommendations.push({
          type: 'info',
          message: `Collection '${collection}' has average query time of ${collStats.avgTime}ms. Consider adding collection-specific indexes.`,
        });
      }
    }
    
    if (recommendations.length === 0) {
      recommendations.push({
        type: 'success',
        message: 'Query performance looks good! All queries executing efficiently.',
      });
    }
    
    return recommendations;
  }

  /**
   * Print formatted report to console
   */
  printReport() {
    const report = this.generateReport();
    
    console.log('\n' + '='.repeat(70));
    console.log('📊 QUERY PERFORMANCE REPORT');
    console.log('='.repeat(70));
    
    console.log('\n📈 Overall Statistics:');
    console.log(`  Total Queries: ${report.summary.count}`);
    console.log(`  Average Time: ${report.summary.avgTime}ms`);
    console.log(`  Min/Max Time: ${report.summary.minTime}ms / ${report.summary.maxTime}ms`);
    console.log(`  Percentiles: p50=${report.summary.p50}ms, p95=${report.summary.p95}ms, p99=${report.summary.p99}ms`);
    console.log(`  Slow Queries: ${report.summary.slowQueries} (>${this.slowQueryThreshold}ms)`);
    console.log(`  Index Usage: ${report.summary.indexUsage}/${report.summary.count} (${report.summary.indexUsagePercent}%)`);
    
    if (Object.keys(report.byCollection).length > 0) {
      console.log('\n📁 By Collection:');
      for (const [collection, stats] of Object.entries(report.byCollection)) {
        console.log(`  ${collection}:`);
        console.log(`    Queries: ${stats.count}, Avg: ${stats.avgTime}ms, p95: ${stats.p95}ms`);
      }
    }
    
    if (report.slowestQueries.length > 0) {
      console.log('\n🐌 Slowest Queries:');
      report.slowestQueries.forEach((q, idx) => {
        console.log(`  ${idx + 1}. ${q.executionTime}ms - ${q.collection}`);
        console.log(`     ${q.query}`);
      });
    }
    
    if (report.recommendations.length > 0) {
      console.log('\n💡 Recommendations:');
      report.recommendations.forEach(rec => {
        const icon = rec.type === 'warning' ? '⚠️ ' : rec.type === 'success' ? '✅' : 'ℹ️ ';
        console.log(`  ${icon} ${rec.message}`);
      });
    }
    
    console.log('\n' + '='.repeat(70) + '\n');
  }

  /**
   * Clear all recorded metrics
   */
  clear() {
    this.queries = [];
  }

  /**
   * Export metrics as JSON
   */
  export() {
    return {
      metrics: this.queries,
      statistics: this.getStatistics(),
      byCollection: this.getStatisticsByCollection(),
      timestamp: new Date(),
    };
  }
}

// Singleton instance
const metrics = new QueryMetrics();

module.exports = {
  QueryMetrics,
  metrics, // Global singleton
};
